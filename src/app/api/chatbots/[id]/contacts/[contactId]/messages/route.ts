import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { broadcastMessage } from "@/lib/realtime/events";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { adminMessageSchema, firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; contactId: string }> };

/** Dashboard reply: stored with role `admin`, visible to the visitor. */
export async function POST(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, contactId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const contact = await db.contact.findFirst({
    where: { id: contactId, botId },
    select: { id: true, channel: true },
  });
  if (!contact) return jsonError("Contact not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = adminMessageSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  const now = new Date();

  const message = await db.message.create({
    data: {
      contactId: contact.id,
      botId,
      channel: contact.channel,
      role: "admin",
      content: parsed.data.content,
      parts: [{ text: parsed.data.content }],
      senderName: auth.user.email,
    },
    select: {
      id: true,
      role: true,
      content: true,
      senderName: true,
      createdAt: true,
    },
  });

  await db.contact.update({
    where: { id: contact.id },
    data: { lastSeen: now },
  });

  const event: RealtimeMessage = {
    id: message.id,
    role: "admin",
    content: message.content,
    senderName: message.senderName,
    createdAt: message.createdAt.toISOString(),
    tokensIn: 0,
    tokensOut: 0,
  };

  await broadcastMessage({
    botId,
    contactId: contact.id,
    message: event,
  });

  return NextResponse.json({
    ok: true,
    message: {
      id: message.id,
      role: message.role,
      content: message.content,
      senderName: message.senderName,
      createdAt: message.createdAt.toISOString(),
      tokensIn: 0,
      tokensOut: 0,
    },
  });
}
