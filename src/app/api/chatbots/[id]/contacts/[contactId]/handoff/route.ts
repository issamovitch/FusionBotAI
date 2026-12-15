import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { broadcastHandoffChanged } from "@/lib/realtime/events";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; contactId: string }> };

/** Clears the handoff and lets the bot answer this visitor again. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, contactId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const contact = await db.contact.findFirst({
    where: { id: contactId, botId },
    select: { id: true },
  });
  if (!contact) return jsonError("Contact not found", 404);

  await db.contact.update({
    where: { id: contact.id },
    data: { handoffAt: null },
  });
  await broadcastHandoffChanged({
    botId,
    contactId: contact.id,
    active: false,
  });

  return NextResponse.json({ ok: true, handoffAt: null });
}
