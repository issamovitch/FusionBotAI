import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { parseBlocks } from "@/lib/blocks/schema";
import { db } from "@/lib/db";
import { describeAiFailure, resolveBotAi } from "@/lib/ai/bot";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { currentFreeUsage, recordBotFreeReply } from "@/lib/ai/usage";
import { sendAiKeyFailureEmail } from "@/lib/email";
import { broadcastContactsChanged, broadcastMessage } from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { rateLimit, sweepRateLimits } from "@/lib/rate-limit";
import { persistWorkflowMessages } from "@/lib/workflows/messages";
import { runWorkflowTurn } from "@/lib/workflows/runtime";
import { maybeCleanupWorkflowLogs } from "@/lib/workflows/runs";
import type { WorkflowTurnOutcome } from "@/lib/workflows/types";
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

  if (channel === "test") return json({ error: "Invalid channel." }, 400);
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
      parts: true,
      createdAt: true,
    },
  });

  return json({
    contactId: contact.id,
    messages: rows
      .reverse()
      .map((row) => ({
        id: row.id,
        role: row.role,
        content: row.content,
        blocks: parseBlocks(row.parts),
        createdAt: row.createdAt.toISOString(),
      })),
  });
}

/**
 * POST /api/chat
 * { botId, visitorId, message, channel = "web" }
 *
 * Upserts the visitor contact, stores the message, loads the last 20 messages
 * and asks Gemini for a reply. The API key never leaves the server.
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
  if (channel === "test") return json({ error: "Invalid channel." }, 400);
  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return json({ error: "Missing visitor id." }, 400);
  }
  if (!message) return json({ error: "Write a message first." }, 400);
  if (message.length > 4000) {
    return json({ error: "That message is too long (4000 characters max)." }, 400);
  }

  void maybeCleanupWorkflowLogs();

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId: botKey }, { id: botKey }] },
    select: {
      id: true,
      name: true,
      createdAt: true,
      instructions: true,
      systemPrompt: true,
      temperature: true,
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

  // Free bots have a monthly AI reply quota. At the cap, keyword/workflow
  // replies keep working and the AI path answers with the fallback message.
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
    parts,
    tokensIn = 0,
    tokensOut = 0,
    model,
    aiReply = false,
  }: {
    text: string;
    parts?: unknown[];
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
        parts:
          parts && parts.length > 0
            ? (parts as Prisma.InputJsonValue)
            : ([{ text }] as Prisma.InputJsonValue),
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
      parts: [{ text: message }] as Prisma.InputJsonValue,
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

  // An active workflow owns the conversation; it asks for fields and only
  // hands back to the knowledge base once its run has finished. With no active
  // run, the same call does keyword and AI routing (phase 3).
  const messageCount = await db.message.count({
    where: { contactId: contact.id },
  });

  // History is needed by the AI router before any workflow decision, and is
  // reused for the knowledge-base answer below.
  const recent = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
    select: { role: true, content: true, parts: true },
  });

  const historyRows = recent.slice().reverse();
  const history = historyRows.map((entry) => ({
    role: entry.role,
    content: entry.content,
    parts: entry.parts,
  }));
  const systemInstruction = (bot.instructions || bot.systemPrompt || "").trim();

  let turn: WorkflowTurnOutcome = { type: "none" };
  try {
    turn = await runWorkflowTurn(
      {
        botId: bot.id,
        contactId: contact.id,
        channel,
        message,
        isFirstMessage: messageCount === 1,
        history: historyRows.map((entry) => ({
          role: entry.role,
          content: entry.content,
        })),
        systemInstruction,
      },
      botAi.service,
      // At the free cap, keyword triggers and workflow steps still run; the
      // AI router is skipped so no further AI tokens are spent.
      { allowAi: !freeLimitReached },
    );
  } catch (error) {
    // A broken workflow must never take the chat down; fall back to the AI.
    console.error(
      "Workflow routing failed:",
      error instanceof Error ? error.message : "unknown error",
    );
  }

  if (turn.type === "workflow" && turn.result.messages.length > 0) {
    const workflowTurn = turn.result;

    const assistantEvents = await persistWorkflowMessages({
      botId: bot.id,
      contactId: contact.id,
      channel,
      messages: workflowTurn.messages,
    });

    // An Ask wrote to the contact: refresh the contact page and contacts list.
    if (workflowTurn.contactUpdated) {
      await broadcastContactsChanged({
        botId: bot.id,
        contactId: contact.id,
      });
    }

    return json({
      reply: workflowTurn.messages
        .map((outbound) => outbound.text)
        .filter(Boolean)
        .join("\n\n"),
      contactId: contact.id,
      messages: [userEvent, ...assistantEvents],
      workflow: {
        id: workflowTurn.workflowId,
        name: workflowTurn.workflowName,
        status: workflowTurn.status,
      },
    });
  }

  // The free cap is only reached with no keyword/workflow reply: answer with
  // the bot's fallback message instead of calling the model.
  if (freeLimitReached) {
    return sendFallback({ limitReached: true });
  }

  let reply: {
    text: string;
    parts: unknown[];
    tokensIn: number;
    tokensOut: number;
    model?: string;
  };
  let aiGenerated = false;

  if (turn.type === "unavailable") {
    // The router already hit the model quota; a second call could only fail.
    // An own-key failure uses the fallback message, never a platform key.
    if (botAi.usesOwnKey) return sendFallback();
    return NextResponse.json(
      { error: UNAVAILABLE_MESSAGE, contactId: contact.id },
      { status: 429, headers: CORS_HEADERS },
    );
  }

  if (turn.type === "answer") {
    // The intent router answered the message itself, so the model is not
    // called a second time.
    reply = {
      text: turn.answer.text,
      parts: turn.answer.parts ?? [{ text: turn.answer.text }],
      tokensIn: turn.answer.tokensIn,
      tokensOut: turn.answer.tokensOut,
      model: turn.answer.model,
    };
    aiGenerated = Boolean(reply.text.trim());
  } else {
    // Free replies are capped so one message cannot cost much more than a
    // normal answer; own-key bots use their configured limit.
    const maxOutputTokens =
      botAi.access === "free"
        ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
        : bot.maxOutputTokens;

    try {
      reply = await botAi.service.chat({
        systemInstruction,
        history,
        maxOutputTokens,
      });
      aiGenerated = Boolean(reply.text.trim());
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
  }

  const text = reply.text?.trim() || botFallback;
  const answerModel = aiGenerated ? (reply.model ?? botAi.model) : null;

  const assistantEvent = await saveAssistant({
    text,
    parts: reply.parts,
    tokensIn: reply.tokensIn,
    tokensOut: reply.tokensOut,
    model: answerModel,
    aiReply: aiGenerated,
  });

  // Count only AI-generated replies for free bots; workflow, keyword and
  // fallback messages never reach this counter.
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
