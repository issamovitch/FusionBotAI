import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { encryptSecret, maskSecret } from "@/lib/secrets";
import { StripeError, validateStripeKey } from "@/lib/stripe";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

async function stripeState(botId: string) {
  const row = await db.bot.findUnique({
    where: { id: botId },
    select: { stripeSecretKey: true },
  });
  const masked = maskSecret(row?.stripeSecretKey ?? null);
  return { connected: Boolean(masked), masked };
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

  const key = typeof raw === "string" ? raw.trim() : "";
  if (!key) {
    await db.bot.update({
      where: { id: botId },
      data: { stripeSecretKey: null },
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

  await db.bot.update({
    where: { id: botId },
    data: { stripeSecretKey: encryptSecret(key) },
  });

  return NextResponse.json({ ok: true, stripe: await stripeState(botId) });
}
