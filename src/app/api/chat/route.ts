import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { describeAiFailure, resolveBotAi } from "@/lib/ai/bot";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { currentFreeUsage, recordBotFreeReply } from "@/lib/ai/usage";
import { sendAiKeyFailureEmail } from "@/lib/email";
import { broadcastMessage } from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { rateLimit, sweepRateLimits } from "@/lib/rate-limit";
import {
  clientCountry,
  clientIp,
  clientLanguage,
  clientUserAgent,
  normalizeChannel,
  parseUserAgent,
  VISITOR_ID_PATTERN,
} from "@/lib/visitor";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
} as const;

const HISTORY_LIMIT = 20;
const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;
const CLIENT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/** Do not email the same own-key failure more often than this. */
const AI_ERROR_EMAIL_COOLDOWN_MS = 6 * 60 * 60 * 1000;

const TOO_FAST_MESSAGE =
  "You're sending messages very quickly. Please wait a moment and try again.";
const UNAVAILABLE_MESSAGE =
  "I'm temporarily unavailable due to high demand. Please try again later.";
const FAILED_MESSAGE =
  "Sorry, I couldn't answer that just now. Please try again.";

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/chat?botId=…&visitorId=…&channel=web
 * Returns the last 50 messages for that visitor, oldest first.
 */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const botKey = (url.searchParams.get("botId") ?? "").trim();
  const visitorId = (url.searchParams.get("visitorId") ?? "").trim();
  const channel = normalizeChannel(url.searchParams.get("channel"));

  if (!botKey) return json({ error: "Missing chatbot." }, 400);
  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return json({ error: "Missing visitor id." }, 400);
  }

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId: botKey }, { id: botKey }] },
    select: { id: true },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);

  const contact = await db.contact.findFirst({
    where: { botId: bot.id, channel, visitorId },
    select: { id: true },
  });
  if (!contact) return json({ messages: [] });

  const rows = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: {
      id: true,
      role: true,
      content: true,
      createdAt: true,
    },
  });

  return json({
    contactId: contact.id,
    messages: rows.reverse().map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      createdAt: row.createdAt.toISOString(),
    })),
  });
}

/**
 * POST /api/chat
 * { botId, visitorId, message, channel = "web" }
 *
 * Upserts the visitor contact, stores the message, loads the last 20 messages
 * and asks the bot's AI provider for a reply. The API key never leaves the
 * server.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  const payload = (body ?? {}) as {
    botId?: unknown;
    visitorId?: unknown;
    message?: unknown;
    channel?: unknown;
    clientId?: unknown;
  };

  const botKey = typeof payload.botId === "string" ? payload.botId.trim() : "";
  const visitorId =
    typeof payload.visitorId === "string" ? payload.visitorId.trim() : "";
  const message =
    typeof payload.message === "string" ? payload.message.trim() : "";
  const channel = normalizeChannel(payload.channel);
  const clientId =
    typeof payload.clientId === "string" &&
    CLIENT_ID_PATTERN.test(payload.clientId)
      ? payload.clientId
      : undefined;

  if (!botKey) return json({ error: "Missing chatbot." }, 400);
  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return json({ error: "Missing visitor id." }, 400);
  }
  if (!message) return json({ error: "Write a message first." }, 400);
  if (message.length > 4000) {
    return json({ error: "That message is too long (4000 characters max)." }, 400);
  }

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId: botKey }, { id: botKey }] },
    select: {
      id: true,
      name: true,
      createdAt: true,
      instructions: true,
      systemPrompt: true,
      fallbackMessage: true,
      maxOutputTokens: true,
      aiAccess: true,
      aiProvider: true,
      model: true,
      apiKey: true,
      apiKeyProvider: true,
      lastAiError: true,
      lastAiErrorAt: true,
      agency: { select: { email: true } },
    },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);

  // Captured once so the helpers below keep a non-null type.
  const botId = bot.id;
  const botName = bot.name;
  const botCreatedAt = bot.createdAt;
  const ownerEmail = bot.agency?.email ?? null;
  const botFallback = bot.fallbackMessage?.trim() || FAILED_MESSAGE;

  const now = new Date();

  // Per-bot access option. Free mode uses the platform OpenAI key only;
  // own-key modes never fall back to a platform key.
  const botAi = resolveBotAi(bot, {
    onOwnKeyError: (failure) => {
      const text = describeAiFailure(failure).slice(0, 500);
      const failedAt = Date.now();
      const lastFailure = bot.lastAiErrorAt
        ? new Date(bot.lastAiErrorAt).getTime()
        : 0;
      const shouldNotify =
        bot.lastAiError !== text ||
        failedAt - lastFailure > AI_ERROR_EMAIL_COOLDOWN_MS;

      // Dashboard alert and owner email, without blocking the reply.
      if (!shouldNotify) return;
      void (async () => {
        await db.bot.update({
          where: { id: bot.id },
          data: { lastAiError: text, lastAiErrorAt: new Date(failedAt) },
        });
        if (bot.agency?.email) {
          await sendAiKeyFailureEmail(bot.agency.email, {
            botName: bot.name,
            botId: bot.id,
            message: text,
          });
        }
      })().catch(() => undefined);
    },
  });

  sweepRateLimits();
  const limit = rateLimit(
    `${bot.id}:${channel}:${visitorId}`,
    RATE_LIMIT,
    RATE_WINDOW_MS,
  );
  if (!limit.ok) {
    return NextResponse.json(
      { error: TOO_FAST_MESSAGE, retryAfter: limit.retryAfterSeconds },
      {
        status: 429,
        headers: { ...CORS_HEADERS, "Retry-After": String(limit.retryAfterSeconds) },
      },
    );
  }

  // Free bots have a monthly AI reply quota. At the cap the visitor gets the
  // bot's fallback message instead of another model call.
  const freeUsage =
    botAi.access === "free"
      ? await currentFreeUsage({ id: bot.id, createdAt: bot.createdAt }, now)
      : null;
  const freeLimitReached = Boolean(freeUsage?.limitReached);

  const ip = clientIp(request);
  const userAgent = clientUserAgent(request);
  const country = clientCountry(request);
  const language = clientLanguage(request);
  const parsed = parseUserAgent(request);

  const contact = await db.contact.upsert({
    where: { botId_channel_visitorId: { botId: bot.id, channel, visitorId } },
    create: {
      botId: bot.id,
      channel,
      visitorId,
      firstSeen: now,
      lastSeen: now,
      ip,
      userAgent,
      country,
      language,
      ...parsed,
    },
    update: { lastSeen: now, ip, userAgent, country, language, ...parsed },
    select: { id: true },
  });

  /** Stores and broadcasts one assistant message (AI answer or fallback). */
  async function saveAssistant({
    text,
    tokensIn = 0,
    tokensOut = 0,
    model,
    aiReply = false,
  }: {
    text: string;
    tokensIn?: number;
    tokensOut?: number;
    model?: string | null;
    aiReply?: boolean;
  }): Promise<RealtimeMessage> {
    const row = await db.message.create({
      data: {
        contactId: contact.id,
        botId,
        channel,
        role: "assistant",
        content: text,
        tokensIn,
        tokensOut,
        ...(model ? { aiModel: model } : {}),
        aiReply,
      },
      select: { id: true, createdAt: true },
    });

    const event: RealtimeMessage = {
      id: row.id,
      role: "assistant",
      content: text,
      senderName: null,
      createdAt: row.createdAt.toISOString(),
      tokensIn,
      tokensOut,
      ...(model ? { model } : {}),
    };

    await broadcastMessage({
      botId,
      contactId: contact.id,
      message: event,
    });
    return event;
  }

  /** The bot's fallback message, used at the free cap and on own-key failures. */
  async function sendFallback(extra: Record<string, unknown> = {}) {
    const text = botFallback;
    const assistantEvent = await saveAssistant({ text });
    return json({
      reply: text,
      contactId: contact.id,
      messages: [userEvent, assistantEvent],
      ...extra,
    });
  }

  const userMessage = await db.message.create({
    data: {
      contactId: contact.id,
      botId: bot.id,
      channel,
      role: "user",
      content: message,
    },
    select: { id: true, createdAt: true },
  });

  const userEvent: RealtimeMessage = {
    id: userMessage.id,
    role: "user",
    content: message,
    senderName: null,
    createdAt: userMessage.createdAt.toISOString(),
    tokensIn: 0,
    tokensOut: 0,
    ...(clientId ? { clientId } : {}),
  };

  // Show the visitor's message on every open dashboard immediately, before
  // waiting for the model.
  await broadcastMessage({
    botId: bot.id,
    contactId: contact.id,
    message: userEvent,
  });

  if (freeLimitReached) {
    return sendFallback({ limitReached: true });
  }

  const recent = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
    select: { role: true, content: true },
  });

  const history = recent
    .slice()
    .reverse()
    .map((entry) => ({ role: entry.role, content: entry.content }));
  const systemInstruction = (bot.instructions || bot.systemPrompt || "").trim();

  // Free replies are capped so one message cannot cost much more than a
  // normal answer; own-key bots use their configured limit.
  const maxOutputTokens =
    botAi.access === "free"
      ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
      : bot.maxOutputTokens;

  let reply: {
    text: string;
    tokensIn: number;
    tokensOut: number;
    model?: string;
  };

  try {
    reply = await botAi.service.chat({
      systemInstruction,
      history,
      maxOutputTokens,
    });
  } catch (error) {
    const status =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : 0;

    // A rejected/expired own key is a configuration problem: tell the owner
    // already did (via onOwnKeyError) and show the fallback to the visitor.
    if (botAi.usesOwnKey) return sendFallback();

    if (status === 429) {
      return NextResponse.json(
        { error: UNAVAILABLE_MESSAGE, contactId: contact.id },
        { status: 429, headers: CORS_HEADERS },
      );
    }

    console.error(
      "[chat] AI request failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return json({ error: FAILED_MESSAGE, contactId: contact.id }, 502);
  }

  const text = reply.text?.trim() || botFallback;
  const aiGenerated = Boolean(reply.text?.trim());
  const answerModel = aiGenerated ? (reply.model ?? botAi.model) : null;

  const assistantEvent = await saveAssistant({
    text,
    tokensIn: reply.tokensIn,
    tokensOut: reply.tokensOut,
    model: answerModel,
    aiReply: aiGenerated,
  });

  // Count only AI-generated replies for free bots; fallback messages never
  // reach this counter.
  if (botAi.access === "free" && aiGenerated) {
    try {
      await recordBotFreeReply({
        botId,
        botName,
        ownerEmail,
        createdAt: botCreatedAt,
      });
    } catch (error) {
      console.error(
        "[chat] Could not record free reply usage:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }

  return json({
    reply: text,
    contactId: contact.id,
    messages: [userEvent, assistantEvent],
  });
}
