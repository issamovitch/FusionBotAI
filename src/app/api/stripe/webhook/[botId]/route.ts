import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { logBotEvent } from "@/lib/bot-logs";
import { db } from "@/lib/db";
import { handleCheckoutSessionEvent } from "@/lib/flows/checkout-confirmation";
import { decryptSecret } from "@/lib/secrets";
import {
  STRIPE_WEBHOOK_EVENTS,
  verifyStripeWebhookSignature,
  type StripeCheckoutSession,
} from "@/lib/stripe";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ botId: string }> };

const HANDLED_EVENTS = new Set<string>(STRIPE_WEBHOOK_EVENTS);

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

/**
 * POST /api/stripe/webhook/:botId
 * Verifies the bot's Stripe signature, deduplicates by event id, then runs the
 * configured After payment / If cancelled flow in the contact's conversation.
 */
export async function POST(request: Request, { params }: Params) {
  const { botId } = await params;

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { stripeWebhookSecret: true },
  });
  if (!bot?.stripeWebhookSecret) {
    if (bot) {
      await logBotEvent({
        botId,
        type: "webhook",
        level: "warning",
        message:
          "A Stripe webhook arrived, but no webhook signing secret is connected for this chatbot.",
      });
    }
    return NextResponse.json(
      { error: "Webhook is not configured for this chatbot." },
      { status: 400 },
    );
  }

  let secret: string;
  try {
    secret = decryptSecret(bot.stripeWebhookSecret);
  } catch {
    await logBotEvent({
      botId,
      type: "webhook",
      level: "warning",
      message:
        "A Stripe webhook arrived, but the saved webhook signing secret could not be read. Reconnect Stripe in Connections.",
    });
    return NextResponse.json(
      { error: "Webhook signing secret is invalid." },
      { status: 400 },
    );
  }

  const rawBody = await request.text();
  if (
    !verifyStripeWebhookSignature(
      rawBody,
      request.headers.get("stripe-signature"),
      secret,
    )
  ) {
    await logBotEvent({
      botId,
      type: "webhook",
      level: "warning",
      message:
        "A Stripe webhook was rejected because its signature did not match the connected webhook secret.",
    });
    return NextResponse.json(
      { error: "Invalid Stripe webhook signature." },
      { status: 400 },
    );
  }

  let event: {
    id?: unknown;
    type?: unknown;
    data?: { object?: unknown };
  };
  try {
    event = JSON.parse(rawBody) as typeof event;
  } catch {
    return NextResponse.json({ error: "Invalid event payload." }, { status: 400 });
  }

  const eventId = typeof event?.id === "string" ? event.id.trim() : "";
  const eventType = typeof event?.type === "string" ? event.type.trim() : "";
  if (!eventId || !eventType) {
    return NextResponse.json({ error: "Invalid event payload." }, { status: 400 });
  }

  try {
    await db.stripeWebhookEvent.create({
      data: { id: eventId, botId, type: eventType },
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      return NextResponse.json({ received: true, duplicate: true });
    }
    console.error(
      "[stripe/webhook] Could not record event:",
      error instanceof Error ? error.message : "unknown error",
    );
    await logBotEvent({
      botId,
      type: "webhook",
      message: `Could not record a Stripe webhook event: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
    });
    return NextResponse.json(
      { error: "Could not record webhook event." },
      { status: 500 },
    );
  }

  try {
    if (HANDLED_EVENTS.has(eventType)) {
      const session = event.data?.object as StripeCheckoutSession | null;
      if (session && typeof session.id === "string") {
        await handleCheckoutSessionEvent({
          botId,
          eventType,
          session,
        });
      }
    }
    return NextResponse.json({ received: true });
  } catch (error) {
    // Let Stripe retry if processing failed before the flow completed.
    await db.stripeWebhookEvent
      .deleteMany({ where: { id: eventId } })
      .catch(() => undefined);
    console.error(
      "[stripe/webhook] Event processing failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    await logBotEvent({
      botId,
      type: "webhook",
      message: `Stripe webhook processing failed: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      contactId:
        typeof event.data?.object === "object" && event.data.object
          ? (() => {
              const metadata = (
                event.data.object as {
                  metadata?: Record<string, unknown>;
                }
              ).metadata;
              const contactId =
                typeof metadata?.contactId === "string"
                  ? metadata.contactId.trim()
                  : "";
              return /^[A-Za-z0-9_-]{1,64}$/.test(contactId)
                ? contactId
                : null;
            })()
          : null,
    });
    return NextResponse.json(
      { error: "Webhook processing failed." },
      { status: 500 },
    );
  }
}
