import { NextResponse } from "next/server";

import { appUrlIsHttps } from "@/lib/app-url";
import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { decryptSecret, encryptSecret, maskSecret } from "@/lib/secrets";
import {
  createStripeWebhookEndpoint,
  deleteStripeWebhookEndpoint,
  StripeError,
  stripeWebhookUrl,
  validateStripeKey,
} from "@/lib/stripe";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function stripeState(botId: string) {
  const row = await db.bot.findUnique({
    where: { id: botId },
    select: {
      stripeSecretKey: true,
      stripeWebhookId: true,
      stripeWebhookSecret: true,
    },
  });
  const masked = maskSecret(row?.stripeSecretKey ?? null);
  const connected = Boolean(masked);
  return {
    connected,
    masked,
    webhookConnected:
      connected && Boolean(row?.stripeWebhookId && row?.stripeWebhookSecret),
    appUrlIsHttps: appUrlIsHttps(),
  };
}

function decryptStoredKey(value: string | null | undefined): string | null {
  if (!value) return null;
  try {
    return decryptSecret(value);
  } catch {
    return null;
  }
}

export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  return NextResponse.json({ stripe: await stripeState(botId) });
}

/** Saves (and validates) or removes the bot's own Stripe secret key. */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  if (
    !body ||
    typeof body !== "object" ||
    !Object.prototype.hasOwnProperty.call(body, "stripeSecretKey")
  ) {
    return jsonError("Missing Stripe key.", 400);
  }

  const raw = (body as { stripeSecretKey?: unknown }).stripeSecretKey;
  if (raw !== null && typeof raw !== "string") {
    return jsonError("Invalid Stripe key.", 400);
  }

  const existing = await db.bot.findUnique({
    where: { id: botId },
    select: { stripeSecretKey: true, stripeWebhookId: true },
  });
  const oldKey = decryptStoredKey(existing?.stripeSecretKey);

  async function removeOldWebhook(fallbackKey?: string): Promise<string | null> {
    const endpointId = existing?.stripeWebhookId;
    if (!endpointId) return null;
    const deleteKey = oldKey ?? fallbackKey;
    if (!deleteKey) {
      console.warn(
        "[stripe] Old webhook exists but the old Stripe key cannot be decrypted; clearing it locally.",
      );
      return null;
    }
    try {
      await deleteStripeWebhookEndpoint(deleteKey, endpointId);
      return null;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "unknown error";
      console.error("[stripe] Could not remove old webhook:", message);
      return message;
    }
  }

  const key = typeof raw === "string" ? raw.trim() : "";

  // Disconnect: remove the Stripe webhook first, then clear local secrets.
  if (!key) {
    const removalError = await removeOldWebhook();
    if (removalError) {
      return jsonError(
        `Could not remove the old Stripe webhook: ${removalError}`,
        502,
      );
    }

    await db.bot.update({
      where: { id: botId },
      data: {
        stripeSecretKey: null,
        stripeWebhookId: null,
        stripeWebhookSecret: null,
      },
    });
    return NextResponse.json({ ok: true, stripe: await stripeState(botId) });
  }

  if (key.length > 500) return jsonError("Invalid Stripe key.", 400);

  try {
    await validateStripeKey(key);
  } catch (error) {
    if (error instanceof StripeError) {
      return jsonError(`Stripe rejected that key: ${error.message}`, 400);
    }
    return jsonError(
      "Could not reach Stripe to validate the key. Try again.",
      502,
    );
  }

  // Key changed: delete the previous endpoint before creating its replacement.
  const removalError = await removeOldWebhook(key);
  if (removalError) {
    return jsonError(
      `Could not remove the old Stripe webhook: ${removalError}`,
      502,
    );
  }

  let webhook: { id: string; secret: string } | null = null;
  if (appUrlIsHttps()) {
    try {
      webhook = await createStripeWebhookEndpoint(
        key,
        stripeWebhookUrl(botId),
      );
    } catch (error) {
      // The old endpoint is gone; avoid showing a stale "Webhook connected"
      // state for the old key.
      await db.bot
        .update({
          where: { id: botId },
          data: { stripeWebhookId: null, stripeWebhookSecret: null },
        })
        .catch(() => undefined);
      const message =
        error instanceof Error ? error.message : "unknown error";
      console.error("[stripe] Could not create webhook endpoint:", message);
      return jsonError(
        `Stripe key validated, but the webhook endpoint could not be created: ${message}`,
        error instanceof StripeError ? 400 : 502,
      );
    }
  }

  await db.bot.update({
    where: { id: botId },
    data: {
      stripeSecretKey: encryptSecret(key),
      stripeWebhookId: webhook?.id ?? null,
      stripeWebhookSecret: webhook?.secret ? encryptSecret(webhook.secret) : null,
    },
  });

  return NextResponse.json({ ok: true, stripe: await stripeState(botId) });
}
