import { NextResponse } from "next/server";

import {
  CHATBOT_INACTIVE_MESSAGE,
  DOMAIN_BLOCKED_MESSAGE,
  isEmbedAllowed,
} from "@/lib/allowed-domains";
import { db } from "@/lib/db";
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

type Params = { params: Promise<{ publicId: string }> };

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * Registers a widget visit. The visitor id (from localStorage) is the
 * identifier; IP and user agent are stored as metadata only.
 */
export async function POST(request: Request, { params }: Params) {
  const { publicId } = await params;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Invalid request" },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const payload = (body ?? {}) as {
    visitorId?: unknown;
    channel?: unknown;
    embedOrigin?: unknown;
  };
  const visitorId =
    typeof payload.visitorId === "string" ? payload.visitorId.trim() : "";
  const channel = normalizeChannel(payload.channel);
  const embedOrigin =
    typeof payload.embedOrigin === "string" ? payload.embedOrigin : null;

  // "test" is reserved for the dashboard test chat.
  if (channel === "test") {
    return NextResponse.json(
      { error: "Invalid channel" },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return NextResponse.json(
      { error: "Invalid visitor id" },
      { status: 400, headers: CORS_HEADERS },
    );
  }

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId }, { id: publicId }] },
    select: { id: true, active: true, allowedDomains: true },
  });

  if (!bot) {
    return NextResponse.json(
      { error: "Chatbot not found" },
      { status: 404, headers: CORS_HEADERS },
    );
  }
  if (!bot.active) {
    return NextResponse.json(
      { error: CHATBOT_INACTIVE_MESSAGE },
      { status: 403, headers: CORS_HEADERS },
    );
  }
  if (
    !isEmbedAllowed({
      allowedDomains: bot.allowedDomains,
      request,
      embedOrigin,
    })
  ) {
    return NextResponse.json(
      { error: DOMAIN_BLOCKED_MESSAGE },
      { status: 403, headers: CORS_HEADERS },
    );
  }

  const now = new Date();
  const ip = clientIp(request);
  const userAgent = clientUserAgent(request);
  const country = clientCountry(request);
  const language = clientLanguage(request);
  const parsed = parseUserAgent(request);

  const contact = await db.contact.upsert({
    where: {
      botId_channel_visitorId: { botId: bot.id, channel, visitorId },
    },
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
    update: {
      lastSeen: now,
      ip,
      userAgent,
      country,
      language,
      ...parsed,
    },
    select: { id: true },
  });

  return NextResponse.json(
    { ok: true, contactId: contact.id },
    { headers: CORS_HEADERS },
  );
}
