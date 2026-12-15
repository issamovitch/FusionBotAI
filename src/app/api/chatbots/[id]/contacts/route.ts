import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { CONTACT_SELECT, toContactRow } from "@/lib/contacts";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  if (new URL(request.url).searchParams.get("handoffCount") === "1") {
    const handoffCount = await db.contact.count({
      where: {
        botId,
        channel: { not: "test" },
        handoffAt: { not: null },
      },
    });
    return NextResponse.json({ handoffCount });
  }

  const contacts = await db.contact.findMany({
    where: { botId, channel: { not: "test" } },
    orderBy: { lastSeen: "desc" },
    select: CONTACT_SELECT,
  });

  return NextResponse.json({ contacts: contacts.map(toContactRow) });
}
