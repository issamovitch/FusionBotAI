import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import {
  CHATBOT_INACTIVE_MESSAGE,
  DOMAIN_BLOCKED_MESSAGE,
  isEmbedAllowed,
} from "@/lib/allowed-domains";
import { db } from "@/lib/db";
import { describeAiFailure, resolveBotAi } from "@/lib/ai/bot";
import { logBotEvent } from "@/lib/bot-logs";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { currentFreeUsage, recordBotFreeReply } from "@/lib/ai/usage";
import { sendAiKeyFailureEmail } from "@/lib/email";
import { transcribeSpeech } from "@/lib/elevenlabs";
import { runTypedMessage } from "@/lib/flows/chat-runtime";
import type { ChatTurnMessage } from "@/lib/flows/chat-runtime";
import { persistFlowMessages } from "@/lib/flows/messages";
import { mediaPayload, textPayload } from "@/lib/flows/message-payload";
import {
  saveUpload,
  UploadError,
  type SavedUpload,
} from "@/lib/flows/uploads";
import { buildVoiceReplyPayload } from "@/lib/flows/voice-reply";
import { decryptSecret } from "@/lib/secrets";
import {
  broadcastContactsChanged,
  broadcastConversationDeleted,
  broadcastMessage,
} from "@/lib/realtime/events";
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
const FAILED_AUDIO_MESSAGE =
  "Couldn't understand the audio, please try again or type.";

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
    select: { id: true, active: true, allowedDomains: true },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);
  if (!bot.active) return json({ error: CHATBOT_INACTIVE_MESSAGE }, 403);
  if (
    !isEmbedAllowed({
      allowedDomains: bot.allowedDomains,
      request,
      embedOrigin: url.searchParams.get("embedOrigin"),
    })
  ) {
    return json({ error: DOMAIN_BLOCKED_MESSAGE }, 403);
  }

  const contact = await db.contact.findFirst({
    where: { botId: bot.id, channel, visitorId },
    select: { id: true, handoffAt: true },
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
      payload: true,
      createdAt: true,
    },
  });

  return json({
    contactId: contact.id,
    handoff: Boolean(contact.handoffAt),
    messages: rows.reverse().map((row) => ({
      id: row.id,
      role: row.role,
      content: row.content,
      payload: row.payload,
      createdAt: row.createdAt.toISOString(),
    })),
  });
}

/**
 * POST /api/chat
 * { botId, visitorId, message, channel = "web" }
 *
 * Upserts the visitor contact, stores the message, then routes it: conversation
 * start flow, AI trigger (with parameter collection) or a normal AI answer.
 */
export async function POST(request: Request) {
  const contentType = (request.headers.get("content-type") ?? "").toLowerCase();
  const isMultipart = contentType.startsWith("multipart/form-data");
  let payload: {
    botId?: unknown;
    visitorId?: unknown;
    message?: unknown;
    channel?: unknown;
    clientId?: unknown;
    embedOrigin?: unknown;
  };
  let voiceFile: File | null = null;
  let voiceDuration: number | undefined;

  if (isMultipart) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return json({ error: "Invalid request" }, 400);
    }
    const field = (name: string) => {
      const entry = form.get(name);
      return typeof entry === "string" ? entry : undefined;
    };
    payload = {
      botId: field("botId"),
      visitorId: field("visitorId"),
      channel: field("channel"),
      clientId: field("clientId"),
      embedOrigin: field("embedOrigin"),
      message: "",
    };
    const audio = form.get("audio");
    if (!audio || typeof audio === "string") {
      return json({ error: "Record a voice message first." }, 400);
    }
    voiceFile = audio;
    const durationValue = field("duration");
    const parsedDuration = durationValue ? Number(durationValue) : NaN;
    if (
      Number.isFinite(parsedDuration) &&
      parsedDuration > 0 &&
      parsedDuration <= 300
    ) {
      voiceDuration = Math.round(parsedDuration * 100) / 100;
    }
  } else {
    let body: unknown;
    try {
      body = await request.json();
    } catch {
      return json({ error: "Invalid request" }, 400);
    }
    payload = (body ?? {}) as typeof payload;
  }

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
  if (!voiceFile && !message) {
    return json({ error: "Write a message first." }, 400);
  }
  if (!voiceFile && message.length > 4000) {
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
      elevenlabsApiKey: true,
      elevenlabsVoiceId: true,
      elevenlabsTtsEnabled: true,
      elevenlabsSttEnabled: true,
      active: true,
      allowedDomains: true,
      agency: { select: { email: true, plan: true } },
    },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);
  if (!bot.active) return json({ error: CHATBOT_INACTIVE_MESSAGE }, 403);
  if (
    !isEmbedAllowed({
      allowedDomains: bot.allowedDomains,
      request,
      embedOrigin:
        typeof payload.embedOrigin === "string" ? payload.embedOrigin : null,
    })
  ) {
    return json({ error: DOMAIN_BLOCKED_MESSAGE }, 403);
  }
  if (voiceFile && !bot.elevenlabsSttEnabled) {
    return json({ error: "Voice messages are not enabled." }, 400);
  }

  const botId = bot.id;
  const botName = bot.name;
  const botCreatedAt = bot.createdAt;
  const ownerEmail = bot.agency?.email ?? null;
  const botFallback = bot.fallbackMessage?.trim() || FAILED_MESSAGE;
  const now = new Date();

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

      if (!shouldNotify) return;
      void (async () => {
        await db.bot.update({
          where: { id: bot.id },
          data: { lastAiError: text, lastAiErrorAt: new Date(failedAt) },
        });
        if (bot.agency?.email) {
          try {
            const sent = await sendAiKeyFailureEmail(bot.agency.email, {
              botName: bot.name,
              botId: bot.id,
              message: text,
            });
            if (!sent.delivered) {
              await logBotEvent({
                botId: bot.id,
                type: "email",
                level: "warning",
                message:
                  "The API key failure alert email was not sent because SMTP is not configured.",
              });
            }
          } catch (error) {
            await logBotEvent({
              botId: bot.id,
              type: "email",
              level: "warning",
              message: `Could not send the API key failure alert email: ${
                error instanceof Error ? error.message : "unknown error"
              }`,
            });
          }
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

  const freeUsage =
    botAi.access === "free"
      ? await currentFreeUsage({ id: bot.id, createdAt: bot.createdAt }, now)
      : null;
  const freeLimitReached = Boolean(freeUsage?.limitReached);

  let savedAudio: SavedUpload | null = null;
  let transcript = "";
  let transcriptionFailed = false;
  let transcriptionFailure = "";

  if (voiceFile) {
    try {
      savedAudio = await saveUpload(bot.id, "audio", voiceFile);
    } catch (error) {
      if (error instanceof UploadError) {
        return json({ error: error.message }, error.status);
      }
      console.error(
        "[chat] Voice upload failed:",
        error instanceof Error ? error.message : "unknown error",
      );
      return json(
        { error: "The voice message could not be saved. Please try again." },
        500,
      );
    }

    let elevenKey: string | null = null;
    if (bot.elevenlabsApiKey) {
      try {
        elevenKey = decryptSecret(bot.elevenlabsApiKey);
      } catch (error) {
        console.error(
          "[elevenlabs] Could not decrypt key for STT:",
          error instanceof Error ? error.message : "unknown error",
        );
      }
    }
    if (!elevenKey) {
      transcriptionFailed = true;
      transcriptionFailure =
        "The voice message could not be transcribed because the ElevenLabs key is missing or unreadable.";
    } else {
      try {
        const text = await transcribeSpeech(
          elevenKey,
          voiceFile,
          voiceFile.name || "voice.webm",
        );
        if (!text) throw new Error("ElevenLabs returned an empty transcript.");
        transcript = text;
      } catch (error) {
        transcriptionFailed = true;
        transcriptionFailure = `Voice message transcription failed: ${
          error instanceof Error ? error.message.slice(0, 300) : "unknown error"
        }`;
        console.error(
          "[elevenlabs] STT failed:",
          error instanceof Error
            ? error.message.slice(0, 300)
            : "unknown error",
        );
      }
    }
  }

  const storedUserText = voiceFile ? transcript : message;
  const userPayload =
    voiceFile && savedAudio
      ? mediaPayload("audio", savedAudio.url, "", savedAudio.name, {
          duration: voiceDuration,
          fileSize: savedAudio.size,
        })
      : undefined;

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

  const userMessage = await db.message.create({
    data: {
      contactId: contact.id,
      botId: bot.id,
      channel,
      role: "user",
      content: storedUserText,
      ...(userPayload
        ? { payload: userPayload as unknown as Prisma.InputJsonValue }
        : {}),
    },
    select: { id: true, createdAt: true },
  });

  const userEvent: RealtimeMessage = {
    id: userMessage.id,
    role: "user",
    content: storedUserText,
    senderName: null,
    createdAt: userMessage.createdAt.toISOString(),
    tokensIn: 0,
    tokensOut: 0,
    ...(userPayload ? { payload: userPayload } : {}),
    ...(clientId ? { clientId } : {}),
  };

  await broadcastMessage({
    botId: bot.id,
    contactId: contact.id,
    message: userEvent,
  });

  if (voiceFile && transcriptionFailed) {
    await logBotEvent({
      botId: bot.id,
      type: "transcription",
      message:
        transcriptionFailure ||
        "The voice message could not be transcribed. Please try again.",
      contactId: contact.id,
    });
  }

  if (contact.handoffAt) {
    return json({
      reply: null,
      handoff: true,
      contactId: contact.id,
      messages: [userEvent],
    });
  }

  if (voiceFile && transcriptionFailed) {
    const failureEvents = await persistFlowMessages({
      botId,
      contactId: contact.id,
      channel,
      messages: [
        {
          text: FAILED_AUDIO_MESSAGE,
          payload: textPayload(FAILED_AUDIO_MESSAGE),
        },
      ],
    });
    return json({
      reply: FAILED_AUDIO_MESSAGE,
      contactId: contact.id,
      messages: [userEvent, ...failureEvents],
    });
  }

  async function sendFallback(extra: Record<string, unknown> = {}) {
    const events = await persistFlowMessages({
      botId,
      contactId: contact.id,
      channel,
      messages: [{ text: botFallback, payload: textPayload(botFallback) }],
    });
    return json({
      reply: botFallback,
      contactId: contact.id,
      messages: [userEvent, ...events],
      ...extra,
    });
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

  const maxOutputTokens =
    botAi.access === "free"
      ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
      : bot.maxOutputTokens;

  let turn;
  try {
    turn = await runTypedMessage({
      bot: {
        id: bot.id,
        name: bot.name,
        instructions: (bot.instructions || bot.systemPrompt || "").trim(),
        fallbackMessage: botFallback,
        ownerEmail,
        aiAccess: bot.aiAccess,
        aiProvider: bot.aiProvider,
        apiKey: bot.apiKey,
        apiKeyProvider: bot.apiKeyProvider,
        agency: bot.agency,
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
      message: storedUserText,
      history,
      isFirstMessage: recent.length <= 1,
      allowAi: !freeLimitReached,
      isTest: false,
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

    await logBotEvent({
      botId: bot.id,
      type: "ai_key",
      message: `AI request failed: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      contactId: contact.id,
    });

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

  if (turn.kind === "limit") {
    await logBotEvent({
      botId: bot.id,
      type: "free_limit",
      level: "warning",
      message:
        "The monthly free AI reply limit was reached; the visitor received the fallback message.",
      contactId: contact.id,
    });
    return sendFallback({ limitReached: true });
  }

  const silent =
    turn.messages.length === 0 &&
    Boolean(turn.trace.trigger) &&
    !turn.trace.error;

  let outgoing: ChatTurnMessage[] =
    turn.messages.length > 0
      ? turn.messages
      : silent
        ? []
        : [
            {
              stepKey: "fallback",
              text: botFallback,
              payload: textPayload(botFallback),
            },
          ];

  // Voice replies only apply to normal AI text answers, never flows, flow AI
  // nodes, buttons, system messages or handoff replies.
  if (
    turn.normalAiReply &&
    outgoing.length === 1 &&
    outgoing[0].payload.kind === "text"
  ) {
    const voicedPayload = await buildVoiceReplyPayload({
      bot: {
        id: bot.id,
        elevenlabsApiKey: bot.elevenlabsApiKey,
        elevenlabsVoiceId: bot.elevenlabsVoiceId,
        elevenlabsTtsEnabled: bot.elevenlabsTtsEnabled,
      },
      text: outgoing[0].text,
      fallbackPayload: outgoing[0].payload,
      logPrefix: "chat",
      contactId: contact.id,
    });
    outgoing = [{ ...outgoing[0], payload: voicedPayload }];
  }

  const events = await persistFlowMessages({
    botId,
    contactId: contact.id,
    channel,
    messages: outgoing.map((entry) => ({
      text: entry.text,
      payload: entry.payload,
      delayBeforeMs: entry.delayBeforeMs,
      tokensIn: entry.tokensIn,
      tokensOut: entry.tokensOut,
      model: entry.model,
    })),
  });

  let handedOff = false;
  if (turn.contactUpdated) {
    await broadcastContactsChanged({ botId, contactId: contact.id });
    const row = await db.contact.findUnique({
      where: { id: contact.id },
      select: { handoffAt: true },
    });
    handedOff = Boolean(row?.handoffAt);
  }

  // Every typed message is one AI call for the free quota; each AI node adds
  // one more. Clicks are free (their route handles parameter/AI nodes).
  const freeCalls =
    botAi.access === "free" && !freeLimitReached
      ? 1 + (turn.aiNodeCalls ?? 0)
      : 0;
  for (let call = 0; call < freeCalls; call += 1) {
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
    reply: outgoing.map((entry) => entry.text).join("\n\n"),
    contactId: contact.id,
    messages: [userEvent, ...events],
    ...(handedOff ? { handoff: true } : {}),
    ...(silent ? { silent: true } : {}),
  });
}

/**
 * DELETE /api/chat
 * { botId, visitorId, channel = "web" }
 * Removes every stored message of the visitor's conversation; the widget's
 * local welcome message stays.
 */
export async function DELETE(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Invalid request" }, 400);
  }

  const payload = (body ?? {}) as {
    botId?: unknown;
    visitorId?: unknown;
    channel?: unknown;
    embedOrigin?: unknown;
  };
  const botKey = typeof payload.botId === "string" ? payload.botId.trim() : "";
  const visitorId =
    typeof payload.visitorId === "string" ? payload.visitorId.trim() : "";
  const channel = normalizeChannel(payload.channel);

  if (!botKey) return json({ error: "Missing chatbot." }, 400);
  if (channel === "test") return json({ error: "Invalid channel." }, 400);
  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return json({ error: "Missing visitor id." }, 400);
  }

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId: botKey }, { id: botKey }] },
    select: { id: true, active: true, allowedDomains: true },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);
  if (!bot.active) return json({ error: CHATBOT_INACTIVE_MESSAGE }, 403);
  if (
    !isEmbedAllowed({
      allowedDomains: bot.allowedDomains,
      request,
      embedOrigin:
        typeof payload.embedOrigin === "string" ? payload.embedOrigin : null,
    })
  ) {
    return json({ error: DOMAIN_BLOCKED_MESSAGE }, 403);
  }

  const contact = await db.contact.findFirst({
    where: { botId: bot.id, channel, visitorId },
    select: { id: true },
  });
  if (!contact) return json({ ok: true });

  await db.message.deleteMany({ where: { contactId: contact.id } });
  await db.contact.update({
    where: { id: contact.id },
    data: { lastSeen: new Date() },
  });
  await broadcastConversationDeleted({
    botId: bot.id,
    contactId: contact.id,
  });

  return json({ ok: true });
}
