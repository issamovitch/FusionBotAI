import { NextResponse } from "next/server";

import { apiUser } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { botChannel, conversationChannel, realtimeSettings } from "@/lib/realtime/config";
import { createRealtimeToken } from "@/lib/realtime/token";

export const dynamic = "force-dynamic";

/**
 * GET /api/realtime/token?botId=…[&contactId=…]
 *
 * Dashboard connection token. The channel list is decided here — a signed-in
 * user only gets the bots they own (admin: all) and, when the contact page is
 * open, that single conversation.
 */
export async function GET(request: Request) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  if (!realtimeSettings().enabled) {
    return NextResponse.json({ disabled: true });
  }

  const url = new URL(request.url);
  const botKey = (url.searchParams.get("botId") ?? "").trim();
  const contactId = (url.searchParams.get("contactId") ?? "").trim();

  if (!botKey) {
    return NextResponse.json({ error: "Missing chatbot" }, { status: 400 });
  }

  const botId = await findOwnedBot(auth.user, botKey);
  if (!botId) {
    return NextResponse.json({ error: "Chatbot not found" }, { status: 404 });
  }

  const channels = [botChannel(botId)];

  if (contactId) {
    const contact = await db.contact.findFirst({
      where: { id: contactId, botId },
      select: { id: true },
    });
    if (!contact) {
      return NextResponse.json({ error: "Contact not found" }, { status: 404 });
    }
    channels.push(conversationChannel(contact.id));
  }

  const token = await createRealtimeToken({
    subject: `user_${auth.user.id}`,
    channels,
  });

  return NextResponse.json(token ?? { disabled: true });
}
