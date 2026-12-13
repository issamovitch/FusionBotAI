import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { conversationChannel, realtimeSettings } from "@/lib/realtime/config";
import { createRealtimeToken } from "@/lib/realtime/token";
import { rateLimit, sweepRateLimits } from "@/lib/rate-limit";
import {
  clientIp,
  normalizeChannel,
  VISITOR_ID_PATTERN,
} from "@/lib/visitor";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
} as const;

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * GET /api/realtime/visitor?botId=…&visitorId=…&channel=web
 *
 * Widget connection token. The visitor only ever receives the conversation
 * channel for their own contact — never the chatbot's contact-list channel.
 */
export async function GET(request: Request) {
  if (!realtimeSettings().enabled) {
    return NextResponse.json(
      { disabled: true },
      { status: 200, headers: CORS_HEADERS },
    );
  }

  const url = new URL(request.url);
  const botKey = (url.searchParams.get("botId") ?? "").trim();
  const visitorId = (url.searchParams.get("visitorId") ?? "").trim();
  const channel = normalizeChannel(url.searchParams.get("channel"));

  if (!botKey) {
    return NextResponse.json(
      { error: "Missing chatbot." },
      { status: 400, headers: CORS_HEADERS },
    );
  }
  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return NextResponse.json(
      { error: "Missing visitor id." },
      { status: 400, headers: CORS_HEADERS },
    );
  }
  if (channel === "test") {
    return NextResponse.json(
      { error: "Invalid channel." },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  sweepRateLimits();
  const limit = rateLimit(
    `realtime-token:${clientIp(request) ?? "unknown"}`,
    120,
    60_000,
  );
  if (!limit.ok) {
    return NextResponse.json(
      { error: "Too many requests." },
      {
        status: 429,
        headers: {
          ...CORS_HEADERS,
          "Retry-After": String(limit.retryAfterSeconds),
        },
      },
    );
  }

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId: botKey }, { id: botKey }] },
    select: { id: true },
  });
  if (!bot) {
    return NextResponse.json(
      { error: "Chatbot not found." },
      { status: 404, headers: CORS_HEADERS },
    );
  }

  const contact = await db.contact.findFirst({
    where: { botId: bot.id, channel, visitorId },
    select: { id: true },
  });

  const token = await createRealtimeToken({
    subject: `visitor_${visitorId}`,
    channels: contact ? [conversationChannel(contact.id)] : [],
  });

  return NextResponse.json(
    {
      ...(token ?? { disabled: true }),
      contactId: contact?.id ?? null,
    },
    { headers: CORS_HEADERS },
  );
}
