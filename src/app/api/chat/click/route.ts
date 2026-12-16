import { NextResponse } from "next/server";
import { z } from "zod";

import {
  CHATBOT_INACTIVE_MESSAGE,
  DOMAIN_BLOCKED_MESSAGE,
  isEmbedAllowed,
} from "@/lib/allowed-domains";
import { db } from "@/lib/db";
import { resolveBotAi } from "@/lib/ai/bot";
import { logBotEvent } from "@/lib/bot-logs";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { currentFreeUsage, recordBotFreeReply } from "@/lib/ai/usage";
import { runButtonAction } from "@/lib/flows/chat-runtime";
import { persistFlowMessages } from "@/lib/flows/messages";
import {
  flowButtonActionSchema,
  flowClickSaveSchema,
} from "@/lib/flows/message-payload";
import { broadcastContactsChanged, broadcastMessage } from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { rateLimit, sweepRateLimits } from "@/lib/rate-limit";
import { firstIssue } from "@/lib/validation";
import { normalizeChannel, VISITOR_ID_PATTERN } from "@/lib/visitor";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
} as const;

const HISTORY_LIMIT = 20;
const CLICK_RATE_LIMIT = 30;
const CLICK_RATE_WINDOW_MS = 60_000;

const requestSchema = z.object({
  botId: z.string().trim().min(1),
  visitorId: z.string().trim().min(1),
  channel: z.string().optional(),
  embedOrigin: z.string().trim().max(300).optional(),
  label: z.string().trim().min(1).max(80),
  action: flowButtonActionSchema,
  save: flowClickSaveSchema.optional(),
});

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/chat/click
 * Records a button/quick-reply click as a visitor message (no AI call), saves
 * the optional value, then runs the flow or returns the URL.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return json({ error: firstIssue(parsed.error) }, 400);

  const channel = normalizeChannel(parsed.data.channel);
  if (channel === "test") return json({ error: "Invalid channel." }, 400);
  if (!VISITOR_ID_PATTERN.test(parsed.data.visitorId)) {
    return json({ error: "Missing visitor id." }, 400);
  }

  if (parsed.data.action.type === "url") {
    try {
      const url = new URL(parsed.data.action.url);
      if (url.protocol !== "http:" && url.protocol !== "https:") {
        return json({ error: "Invalid link." }, 400);
      }
    } catch {
      return json({ error: "Invalid link." }, 400);
    }
  }

  const bot = await db.bot.findFirst({
    where: {
      OR: [{ publicId: parsed.data.botId }, { id: parsed.data.botId }],
    },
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
      active: true,
      allowedDomains: true,
      agency: { select: { email: true } },
    },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);
  if (!bot.active) return json({ error: CHATBOT_INACTIVE_MESSAGE }, 403);
  if (
    !isEmbedAllowed({
      allowedDomains: bot.allowedDomains,
      request,
      embedOrigin: parsed.data.embedOrigin ?? null,
    })
  ) {
    return json({ error: DOMAIN_BLOCKED_MESSAGE }, 403);
  }

  const contact = await db.contact.findFirst({
    where: {
      botId: bot.id,
      channel,
      visitorId: parsed.data.visitorId,
    },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      avatarUrl: true,
      country: true,
      handoffAt: true,
    },
  });
  if (!contact) return json({ error: "Start a conversation first." }, 404);
  if (contact.handoffAt) {
    return json({
      ok: true,
      handoff: true,
      contactId: contact.id,
      messages: [],
    });
  }

  sweepRateLimits();
  const limit = rateLimit(
    `click:${contact.id}`,
    CLICK_RATE_LIMIT,
    CLICK_RATE_WINDOW_MS,
  );
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Please wait a moment and try again." },
      {
        status: 429,
        headers: {
          ...CORS_HEADERS,
          "Retry-After": String(limit.retryAfterSeconds),
        },
      },
    );
  }

  const clickRow = await db.message.create({
    data: {
      contactId: contact.id,
      botId: bot.id,
      channel,
      role: "user",
      content: parsed.data.label,
    },
    select: { id: true, createdAt: true },
  });

  await db.contact.update({
    where: { id: contact.id },
    data: { lastSeen: new Date() },
  });

  const clickEvent: RealtimeMessage = {
    id: clickRow.id,
    role: "user",
    content: parsed.data.label,
    senderName: null,
    createdAt: clickRow.createdAt.toISOString(),
    tokensIn: 0,
    tokensOut: 0,
  };

  await broadcastMessage({
    botId: bot.id,
    contactId: contact.id,
    message: clickEvent,
  });

  const botAi = resolveBotAi(bot);
  const now = new Date();
  const freeUsage =
    botAi.access === "free"
      ? await currentFreeUsage({ id: bot.id, createdAt: bot.createdAt }, now)
      : null;
  const freeLimitReached = Boolean(freeUsage?.limitReached);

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

  const maxOutputTokens =
    botAi.access === "free"
      ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
      : bot.maxOutputTokens;

  let result;
  try {
    result = await runButtonAction({
      bot: {
        id: bot.id,
        name: bot.name,
        instructions: (bot.instructions || bot.systemPrompt || "").trim(),
        fallbackMessage: bot.fallbackMessage,
        ownerEmail: bot.agency?.email ?? null,
      },
      ai: botAi.service,
      contact: {
        id: contact.id,
        botId: bot.id,
        firstName: contact.firstName,
        lastName: contact.lastName,
        email: contact.email,
        phone: contact.phone,
        avatarUrl: contact.avatarUrl,
        country: contact.country,
      },
      history,
      action: parsed.data.action,
      save: parsed.data.save,
      isTest: false,
      allowAi: !freeLimitReached,
      maxOutputTokens,
    });
  } catch (error) {
    console.error(
      "[chat/click] Action failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    await logBotEvent({
      botId: bot.id,
      type: "ai_key",
      message: `A button action failed: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      contactId: contact.id,
    });
    return json({ error: "That action could not be completed." }, 500);
  }

  let handedOff = false;
  if (result.contactUpdated) {
    await broadcastContactsChanged({ botId: bot.id, contactId: contact.id });
    const row = await db.contact.findUnique({
      where: { id: contact.id },
      select: { handoffAt: true },
    });
    handedOff = Boolean(row?.handoffAt);
  }

  if (result.kind === "url") {
    return json({
      ok: true,
      url: result.url,
      contactId: contact.id,
      ...(handedOff ? { handoff: true } : {}),
      messages: [clickEvent],
    });
  }

  if (result.messages.length === 0) {
    const silent = Boolean(result.trace.trigger) && !result.trace.error;
    if (silent) {
      return json({
        ok: true,
        contactId: contact.id,
        messages: [clickEvent],
        silent: true,
        ...(handedOff ? { handoff: true } : {}),
      });
    }
    return json(
      {
        error: "That action is not available right now.",
        contactId: contact.id,
        messages: [clickEvent],
      },
      409,
    );
  }

  const events = await persistFlowMessages({
    botId: bot.id,
    contactId: contact.id,
    channel,
    messages: result.messages.map((message) => ({
      text: message.text,
      payload: message.payload,
      delayBeforeMs: message.delayBeforeMs,
      tokensIn: message.tokensIn,
      tokensOut: message.tokensOut,
      model: message.model,
    })),
  });

  const clickCalls =
    botAi.access === "free" && !freeLimitReached
      ? (result.aiUsed ? 1 : 0) + (result.aiNodeCalls ?? 0)
      : 0;
  for (let call = 0; call < clickCalls; call += 1) {
    try {
      await recordBotFreeReply({
        botId: bot.id,
        botName: bot.name,
        ownerEmail: bot.agency?.email ?? null,
        createdAt: bot.createdAt,
      });
    } catch (error) {
      console.error(
        "[chat/click] Could not record free reply usage:",
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }

  return json({
    ok: true,
    contactId: contact.id,
    reply: result.messages.map((message) => message.text).join("\n\n"),
    messages: [clickEvent, ...events],
    ...(handedOff ? { handoff: true } : {}),
  });
}
