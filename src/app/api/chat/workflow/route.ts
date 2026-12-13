import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { broadcastContactsChanged } from "@/lib/realtime/events";
import { rateLimit, sweepRateLimits } from "@/lib/rate-limit";
import { persistWorkflowMessages } from "@/lib/workflows/messages";
import { startWorkflowRun } from "@/lib/workflows/runtime";
import { normalizeChannel, VISITOR_ID_PATTERN } from "@/lib/visitor";

export const dynamic = "force-dynamic";

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Cache-Control": "no-store",
} as const;

const RATE_LIMIT = 10;
const RATE_WINDOW_MS = 60_000;
const WORKFLOW_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: CORS_HEADERS });
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

/**
 * POST /api/chat/workflow
 * { botId, visitorId, workflowId, channel = "web" }
 *
 * Starts a saved workflow directly, used by "go to workflow" buttons.
 * The visitor must already have a contact for this chatbot.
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
    workflowId?: unknown;
    channel?: unknown;
  };

  const botKey = typeof payload.botId === "string" ? payload.botId.trim() : "";
  const visitorId =
    typeof payload.visitorId === "string" ? payload.visitorId.trim() : "";
  const workflowId =
    typeof payload.workflowId === "string" ? payload.workflowId.trim() : "";
  const channel = normalizeChannel(payload.channel);

  if (!botKey) return json({ error: "Missing chatbot." }, 400);
  if (channel === "test") return json({ error: "Invalid channel." }, 400);
  if (!VISITOR_ID_PATTERN.test(visitorId)) {
    return json({ error: "Missing visitor id." }, 400);
  }
  if (!WORKFLOW_ID_PATTERN.test(workflowId)) {
    return json({ error: "Missing workflow." }, 400);
  }

  const bot = await db.bot.findFirst({
    where: { OR: [{ publicId: botKey }, { id: botKey }] },
    select: { id: true },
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

  const contact = await db.contact.findFirst({
    where: { botId: bot.id, channel, visitorId },
    select: { id: true },
  });
  if (!contact) return json({ error: "Start a conversation first." }, 404);

  let turn: Awaited<ReturnType<typeof startWorkflowRun>> = null;
  try {
    turn = await startWorkflowRun({
      botId: bot.id,
      contactId: contact.id,
      channel,
      workflowId,
    });
  } catch (error) {
    console.error(
      "Workflow start failed:",
      error instanceof Error ? error.message : "unknown error",
    );
    return json({ error: "Could not start that workflow." }, 500);
  }

  if (!turn) {
    return json({ error: "That workflow is not available." }, 404);
  }

  const messages = await persistWorkflowMessages({
    botId: bot.id,
    contactId: contact.id,
    channel,
    messages: turn.messages,
  });

  if (turn.contactUpdated) {
    await broadcastContactsChanged({
      botId: bot.id,
      contactId: contact.id,
    });
  }

  return json({
    reply: turn.messages
      .map((message) => message.text)
      .filter(Boolean)
      .join("\n\n"),
    contactId: contact.id,
    messages,
    workflow: {
      id: turn.workflowId,
      name: turn.workflowName,
      status: turn.status,
    },
  });
}
