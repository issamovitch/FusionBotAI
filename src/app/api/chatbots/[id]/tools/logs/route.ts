import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import {
  logRetentionCutoff,
  pruneBotLogs,
} from "@/lib/bot-logs";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { isBotLogType, LOG_TYPES } from "@/lib/log-types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

function parseDateBoundary(value: string, endOfDay: boolean): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00.000"}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Lists errors/warnings for one chatbot (last 30 days, filterable). */
export async function GET(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  await pruneBotLogs(botId);

  const url = new URL(request.url);
  const typeParam = (url.searchParams.get("type") ?? "").trim();
  const fromParam = (url.searchParams.get("from") ?? "").trim();
  const toParam = (url.searchParams.get("to") ?? "").trim();

  if (typeParam && !isBotLogType(typeParam)) {
    return jsonError("Invalid log type.", 400);
  }

  const cutoff = logRetentionCutoff();
  let from = parseDateBoundary(fromParam, false);
  const to = parseDateBoundary(toParam, true);
  if (fromParam && !from) return jsonError("Invalid start date.", 400);
  if (toParam && !to) return jsonError("Invalid end date.", 400);

  if (from && from < cutoff) from = cutoff;
  if (!from && to && cutoff > to) {
    return NextResponse.json({ logs: [], types: LOG_TYPES });
  }

  const createdAt: { gte?: Date; lte?: Date } = { gte: from ?? cutoff };
  if (to) createdAt.lte = to;

  const rows = await db.botLog.findMany({
    where: {
      botId,
      ...(typeParam ? { type: typeParam } : {}),
      createdAt,
    },
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true,
      level: true,
      type: true,
      message: true,
      flowId: true,
      flowName: true,
      nodeKey: true,
      nodeLabel: true,
      contactId: true,
      createdAt: true,
    },
  });

  return NextResponse.json({
    logs: rows.map((row) => ({
      ...row,
      createdAt: row.createdAt.toISOString(),
    })),
    types: LOG_TYPES,
  });
}

/** Clears every log entry for one chatbot. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  await db.botLog.deleteMany({ where: { botId } });
  return NextResponse.json({ ok: true });
}
