import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { contactDisplayName } from "@/lib/contacts";
import {
  parseDateBoundary,
  safeFilenamePart,
  toCsv,
} from "@/lib/csv";
import { db } from "@/lib/db";
import { parseMessagePayload } from "@/lib/flows/message-payload";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const ROLE_LABELS: Record<string, string> = {
  user: "Visitor",
  assistant: "Bot",
  admin: "Human",
};

/** GET /api/chatbots/:id/export/conversations?from=YYYY-MM-DD&to=YYYY-MM-DD */
export async function GET(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const url = new URL(request.url);
  const from = parseDateBoundary(url.searchParams.get("from"), false);
  const to = parseDateBoundary(url.searchParams.get("to"), true);
  if (from === "invalid") return jsonError("Invalid start date.", 400);
  if (to === "invalid") return jsonError("Invalid end date.", 400);
  if (from && to && from > to) {
    return jsonError("The start date must be before the end date.", 400);
  }

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: { publicId: true, name: true },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  const createdAt: { gte?: Date; lte?: Date } = {};
  if (from) createdAt.gte = from;
  if (to) createdAt.lte = to;

  const messages = await db.message.findMany({
    where: {
      botId,
      contact: { is: { channel: { not: "test" } } },
      ...(Object.keys(createdAt).length > 0 ? { createdAt } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      role: true,
      content: true,
      payload: true,
      senderName: true,
      createdAt: true,
      contact: {
        select: {
          id: true,
          visitorId: true,
          firstName: true,
          lastName: true,
          email: true,
          phone: true,
        },
      },
    },
  });

  const columns = [
    "contact_id",
    "contact_name",
    "contact_email",
    "contact_phone",
    "visitor_id",
    "date",
    "sender",
    "sender_name",
    "message_text",
    "transcript",
  ];

  const rows = messages.map((message) => {
    const payload = parseMessagePayload(message.payload);
    const transcript =
      payload?.kind === "audio" && message.role === "user"
        ? message.content
        : payload?.kind === "voice"
          ? payload.text
          : "";
    return [
      message.contact.id,
      contactDisplayName(message.contact),
      message.contact.email ?? "",
      message.contact.phone ?? "",
      message.contact.visitorId,
      message.createdAt.toISOString(),
      ROLE_LABELS[message.role] ?? message.role,
      message.senderName ?? "",
      message.content,
      transcript,
    ];
  });

  const csv = toCsv(columns, rows);
  const date = new Date().toISOString().slice(0, 10);
  const filename = `conversations-${safeFilenamePart(bot.publicId)}-${date}.csv`;

  return new NextResponse(csv, {
    status: 200,
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
