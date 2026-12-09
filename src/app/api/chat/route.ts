import type { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { generateChatReply } from "@/lib/gemini";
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

const TOO_FAST_MESSAGE =
  "You're sending messages very quickly. Please wait a moment and try again.";
const BUSY_MESSAGE =
  "I'm getting a lot of requests right now. Please try again in a minute.";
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
    select: { role: true, content: true, createdAt: true },
  });

  return json({
    messages: rows
      .reverse()
      .map((row) => ({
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
  };

  const botKey = typeof payload.botId === "string" ? payload.botId.trim() : "";
  const visitorId =
    typeof payload.visitorId === "string" ? payload.visitorId.trim() : "";
  const message =
    typeof payload.message === "string" ? payload.message.trim() : "";
  const channel = normalizeChannel(payload.channel);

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
      instructions: true,
      systemPrompt: true,
      temperature: true,
      fallbackMessage: true,
    },
  });
  if (!bot) return json({ error: "Chatbot not found." }, 404);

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

  const now = new Date();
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

  await db.message.create({
    data: {
      contactId: contact.id,
      botId: bot.id,
      channel,
      role: "user",
      content: message,
      parts: [{ text: message }] as Prisma.InputJsonValue,
    },
  });

  const recent = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
    select: { role: true, content: true, parts: true },
  });

  const history = recent
    .slice()
    .reverse()
    .map((entry) => ({
      role: entry.role,
      content: entry.content,
      parts: entry.parts,
    }));

  const systemInstruction = (bot.instructions || bot.systemPrompt || "").trim();

  let reply: { text: string; parts: unknown[]; tokensIn: number; tokensOut: number };
  try {
    reply = await generateChatReply({ systemInstruction, history });
  } catch (error) {
    const status =
      typeof error === "object" &&
      error !== null &&
      "status" in error &&
      typeof (error as { status?: unknown }).status === "number"
        ? (error as { status: number }).status
        : 0;

    if (status === 429) {
      return NextResponse.json(
        { error: BUSY_MESSAGE },
        { status: 429, headers: CORS_HEADERS },
      );
    }

    console.error(
      "[chat] Gemini request failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return json({ error: FAILED_MESSAGE }, 502);
  }

  const text = reply.text?.trim() || bot.fallbackMessage || FAILED_MESSAGE;

  await db.message.create({
    data: {
      contactId: contact.id,
      botId: bot.id,
      channel,
      role: "assistant",
      content: text,
      tokensIn: reply.tokensIn,
      tokensOut: reply.tokensOut,
      parts:
        reply.parts.length > 0
          ? (reply.parts as Prisma.InputJsonValue)
          : ([{ text }] as Prisma.InputJsonValue),
    },
  });

  return json({ reply: text, contactId: contact.id });
}
