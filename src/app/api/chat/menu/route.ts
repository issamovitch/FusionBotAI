import { NextResponse } from "next/server";
import { z } from "zod";

import {
  CHATBOT_INACTIVE_MESSAGE,
  DOMAIN_BLOCKED_MESSAGE,
  isEmbedAllowed,
} from "@/lib/allowed-domains";
import {
  businessHoursStatus,
  handoffMessageWithOfflineNotice,
} from "@/lib/business-hours";
import { logBotEvent } from "@/lib/bot-logs";
import { db } from "@/lib/db";
import { sendFlowEmail } from "@/lib/email";
import { persistFlowMessages } from "@/lib/flows/messages";
import { textPayload } from "@/lib/flows/message-payload";
import { MENU_LABELS } from "@/lib/menu-config";
import {
  broadcastConversationDeleted,
  broadcastHandoffChanged,
  broadcastMessage,
} from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { rateLimit, sweepRateLimits } from "@/lib/rate-limit";
import { firstIssue } from "@/lib/validation";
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

const MENU_RATE_LIMIT = 30;
const MENU_RATE_WINDOW_MS = 60_000;

const requestSchema = z.object({
  botId: z.string().trim().min(1),
  visitorId: z.string().trim().min(1),
  channel: z.string().optional(),
  embedOrigin: z.string().trim().max(300).optional(),
  action: z.enum(["restart", "clear", "handoff"]),
});

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/chat/menu
 * Built-in widget menu actions. The click is recorded and broadcast as a
 * visitor message (like a button click), then the action is applied.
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

  const bot = await db.bot.findFirst({
    where: {
      OR: [{ publicId: parsed.data.botId }, { id: parsed.data.botId }],
    },
    select: {
      id: true,
      name: true,
      active: true,
      allowedDomains: true,
      businessHours: true,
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

  sweepRateLimits();
  const limit = rateLimit(
    `menu:${bot.id}:${parsed.data.visitorId}`,
    MENU_RATE_LIMIT,
    MENU_RATE_WINDOW_MS,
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

  const now = new Date();
  const ip = clientIp(request);
  const userAgent = clientUserAgent(request);
  const country = clientCountry(request);
  const language = clientLanguage(request);
  const parsedAgent = parseUserAgent(request);

  const contact = await db.contact.upsert({
    where: {
      botId_channel_visitorId: {
        botId: bot.id,
        channel,
        visitorId: parsed.data.visitorId,
      },
    },
    create: {
      botId: bot.id,
      channel,
      visitorId: parsed.data.visitorId,
      firstSeen: now,
      lastSeen: now,
      ip,
      userAgent,
      country,
      language,
      ...parsedAgent,
    },
    update: {
      lastSeen: now,
      ip,
      userAgent,
      country,
      language,
      ...parsedAgent,
    },
    select: {
      id: true,
      handoffAt: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
    },
  });

  const action = parsed.data.action;
  const label = MENU_LABELS[action];

  const clickRow = await db.message.create({
    data: {
      contactId: contact.id,
      botId: bot.id,
      channel,
      role: "user",
      content: label,
    },
    select: { id: true, createdAt: true },
  });

  const clickEvent: RealtimeMessage = {
    id: clickRow.id,
    role: "user",
    content: label,
    senderName: null,
    createdAt: clickRow.createdAt.toISOString(),
    tokensIn: 0,
    tokensOut: 0,
  };

  if (action === "handoff") {
    if (!contact.handoffAt) {
      await db.contact.update({
        where: { id: contact.id },
        data: { handoffAt: now },
      });
    }
    await broadcastMessage({
      botId: bot.id,
      contactId: contact.id,
      message: clickEvent,
    });

    const isOpen = businessHoursStatus(bot.businessHours, now).isOpen;
    const notice = handoffMessageWithOfflineNotice("", isOpen);
    const noticeEvents = notice
      ? await persistFlowMessages({
          botId: bot.id,
          contactId: contact.id,
          channel,
          messages: [{ text: notice, payload: textPayload(notice) }],
        })
      : [];

    await broadcastHandoffChanged({
      botId: bot.id,
      contactId: contact.id,
      active: true,
    });

    if (bot.agency?.email) {
      const name =
        [contact.firstName, contact.lastName].filter(Boolean).join(" ") ||
        "A visitor";
      try {
        const sent = await sendFlowEmail({
          to: bot.agency.email,
          subject: `Conversation handed off — ${bot.name}`,
          text: [
            `${name} asked for a human in “${bot.name}”.`,
            contact.email ? `Email: ${contact.email}` : "",
            contact.phone ? `Phone: ${contact.phone}` : "",
            isOpen
              ? "The bot is paused for this visitor until a human replies."
              : "Requested outside business hours — the team is currently offline. The bot is paused until a human replies.",
          ]
            .filter(Boolean)
            .join("\n"),
        });
        if (!sent.delivered) {
          await logBotEvent({
            botId: bot.id,
            type: "email",
            level: "warning",
            message:
              "The handoff notification email was not sent because SMTP is not configured.",
          });
        }
      } catch (error) {
        await logBotEvent({
          botId: bot.id,
          type: "email",
          message: `Could not send the handoff notification email: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
          contactId: contact.id,
        });
      }
    }

    return json({
      ok: true,
      contactId: contact.id,
      handoff: true,
      messages: [clickEvent, ...noticeEvents],
    });
  }

  // clear / restart: keep the menu click as the visitor's message and remove
  // every older message in this conversation.
  await db.message.deleteMany({
    where: { contactId: contact.id, id: { not: clickRow.id } },
  });

  if (action === "restart") {
    await db.contact.update({
      where: { id: contact.id },
      data: { handoffAt: null, lastSeen: now },
    });
  }

  await broadcastConversationDeleted({
    botId: bot.id,
    contactId: contact.id,
  });
  await broadcastMessage({
    botId: bot.id,
    contactId: contact.id,
    message: clickEvent,
  });

  if (action === "restart") {
    await broadcastHandoffChanged({
      botId: bot.id,
      contactId: contact.id,
      active: false,
    });
  }

  return json({
    ok: true,
    contactId: contact.id,
    cleared: true,
    handoff: action === "restart" ? false : Boolean(contact.handoffAt),
    messages: [clickEvent],
  });
}
