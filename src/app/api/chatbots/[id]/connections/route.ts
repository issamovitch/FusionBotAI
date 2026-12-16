import { NextResponse } from "next/server";

import { appUrlIsHttps } from "@/lib/app-url";
import { apiUser, jsonError } from "@/lib/auth-guard";
import { logBotEvent } from "@/lib/bot-logs";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  ElevenLabsError,
  validateElevenLabsKey,
} from "@/lib/elevenlabs";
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

async function elevenLabsState(botId: string) {
  const row = await db.bot.findUnique({
    where: { id: botId },
    select: {
      elevenlabsApiKey: true,
      elevenlabsVoiceId: true,
      elevenlabsTtsEnabled: true,
      elevenlabsSttEnabled: true,
    },
  });
  const masked = maskSecret(row?.elevenlabsApiKey ?? null);
  return {
    connected: Boolean(masked),
    masked,
    voiceId: row?.elevenlabsVoiceId ?? "",
    ttsEnabled: Boolean(row?.elevenlabsTtsEnabled),
    sttEnabled: Boolean(row?.elevenlabsSttEnabled),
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

  return NextResponse.json({
    stripe: await stripeState(botId),
    elevenlabs: await elevenLabsState(botId),
  });
}

async function patchStripe(botId: string, body: Record<string, unknown>) {
  const raw = body.stripeSecretKey;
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
      await logBotEvent({
        botId,
        type: "webhook",
        level: "warning",
        message: `Could not remove the old Stripe webhook endpoint: ${message}`,
      });
      return message;
    }
  }

  const key = typeof raw === "string" ? raw.trim() : "";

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
      await logBotEvent({
        botId,
        type: "stripe_key",
        level: "warning",
        message: `Stripe rejected the key: ${error.message}`,
      });
      return jsonError(`Stripe rejected that key: ${error.message}`, 400);
    }
    await logBotEvent({
      botId,
      type: "stripe_key",
      level: "warning",
      message:
        "Could not reach Stripe to validate the key. Check the connection and try again.",
    });
    return jsonError(
      "Could not reach Stripe to validate the key. Try again.",
      502,
    );
  }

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
      await db.bot
        .update({
          where: { id: botId },
          data: { stripeWebhookId: null, stripeWebhookSecret: null },
        })
        .catch(() => undefined);
      const message =
        error instanceof Error ? error.message : "unknown error";
      console.error("[stripe] Could not create webhook endpoint:", message);
      await logBotEvent({
        botId,
        type: "webhook",
        level: "warning",
        message: `Could not create the Stripe webhook endpoint: ${message}`,
      });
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

async function patchElevenLabs(botId: string, body: Record<string, unknown>) {
  const hasKey = Object.prototype.hasOwnProperty.call(body, "elevenlabsApiKey");
  const hasVoice = Object.prototype.hasOwnProperty.call(
    body,
    "elevenlabsVoiceId",
  );
  const hasTts = Object.prototype.hasOwnProperty.call(
    body,
    "elevenlabsTtsEnabled",
  );
  const hasStt = Object.prototype.hasOwnProperty.call(
    body,
    "elevenlabsSttEnabled",
  );
  if (!hasKey && !hasVoice && !hasTts && !hasStt) {
    return jsonError("Missing ElevenLabs settings.", 400);
  }

  const existing = await db.bot.findUnique({
    where: { id: botId },
    select: {
      elevenlabsApiKey: true,
      elevenlabsVoiceId: true,
      elevenlabsTtsEnabled: true,
      elevenlabsSttEnabled: true,
    },
  });

  // Disconnect clears the key, selected voice and both voice switches.
  if (hasKey) {
    const raw = body.elevenlabsApiKey;
    if (raw !== null && typeof raw !== "string") {
      return jsonError("Invalid ElevenLabs key.", 400);
    }
    const incoming = typeof raw === "string" ? raw.trim() : "";
    if (!incoming) {
      await db.bot.update({
        where: { id: botId },
        data: {
          elevenlabsApiKey: null,
          elevenlabsVoiceId: null,
          elevenlabsTtsEnabled: false,
          elevenlabsSttEnabled: false,
        },
      });
      return NextResponse.json({
        ok: true,
        elevenlabs: await elevenLabsState(botId),
      });
    }
  }

  let storedKey = existing?.elevenlabsApiKey ?? null;
  let voiceId = existing?.elevenlabsVoiceId ?? null;
  let ttsEnabled = existing?.elevenlabsTtsEnabled ?? false;
  let sttEnabled = existing?.elevenlabsSttEnabled ?? false;

  if (hasKey) {
    const key = (body.elevenlabsApiKey as string).trim();
    if (key.length > 1000) return jsonError("Invalid ElevenLabs key.", 400);
    try {
      await validateElevenLabsKey(key);
    } catch (error) {
      if (error instanceof ElevenLabsError && error.status < 500) {
        await logBotEvent({
          botId,
          type: "elevenlabs_key",
          level: "warning",
          message: `ElevenLabs rejected the key: ${error.message}`,
        });
        return jsonError(`ElevenLabs rejected that key: ${error.message}`, 400);
      }
      await logBotEvent({
        botId,
        type: "elevenlabs_key",
        level: "warning",
        message:
          "Could not reach ElevenLabs to validate the key. Check the connection and try again.",
      });
      return jsonError(
        "Could not reach ElevenLabs to validate the key. Try again.",
        502,
      );
    }
    const oldPlain = decryptStoredKey(existing?.elevenlabsApiKey);
    if (oldPlain !== key) {
      // A different account may not have the previously selected voice.
      voiceId = null;
      ttsEnabled = false;
    }
    storedKey = encryptSecret(key);
  }

  if (hasVoice) {
    const raw = body.elevenlabsVoiceId;
    if (raw !== null && typeof raw !== "string") {
      return jsonError("Invalid voice.", 400);
    }
    const nextVoice = typeof raw === "string" ? raw.trim() : "";
    if (nextVoice.length > 200) return jsonError("Invalid voice.", 400);
    voiceId = nextVoice || null;
    if (!voiceId) ttsEnabled = false;
  }

  if (hasTts) {
    const raw = body.elevenlabsTtsEnabled;
    if (typeof raw !== "boolean") {
      return jsonError("Invalid voice replies setting.", 400);
    }
    if (raw && !voiceId) {
      return jsonError("Choose a voice before enabling voice replies.", 400);
    }
    ttsEnabled = raw;
  }

  if (hasStt) {
    const raw = body.elevenlabsSttEnabled;
    if (typeof raw !== "boolean") {
      return jsonError("Invalid voice messages setting.", 400);
    }
    sttEnabled = raw;
  }

  if ((ttsEnabled || sttEnabled || voiceId) && !storedKey) {
    return jsonError("Connect ElevenLabs in the Connections tab first.", 400);
  }

  await db.bot.update({
    where: { id: botId },
    data: {
      elevenlabsApiKey: storedKey,
      elevenlabsVoiceId: voiceId,
      elevenlabsTtsEnabled: ttsEnabled,
      elevenlabsSttEnabled: sttEnabled,
    },
  });

  return NextResponse.json({
    ok: true,
    elevenlabs: await elevenLabsState(botId),
  });
}

/** Saves/removes Stripe or ElevenLabs connection settings and switches. */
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

  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonError("Invalid request", 400);
  }
  const record = body as Record<string, unknown>;

  if (Object.prototype.hasOwnProperty.call(record, "stripeSecretKey")) {
    return patchStripe(botId, record);
  }

  return patchElevenLabs(botId, record);
}
