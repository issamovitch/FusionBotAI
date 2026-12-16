import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; linkId: string }> };

/** Deletes a magic link, revoking it immediately. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, linkId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const deleted = await db.magicLink.deleteMany({
    where: { id: linkId, botId },
  });
  if (deleted.count === 0) return jsonError("Link not found", 404);

  return NextResponse.json({ ok: true });
}
