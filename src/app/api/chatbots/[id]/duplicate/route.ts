import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { CHATBOT_SELECT, findOwnedBot, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { duplicateBot } from "@/lib/duplicate-bot";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Duplicates a chatbot the signed-in user owns (admin: any). */
export async function POST(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const result = await duplicateBot(botId);
  if (!result.ok) return jsonError(result.error, 500);

  const chatbot = await db.bot.findUnique({
    where: { id: result.id },
    select: CHATBOT_SELECT,
  });
  if (!chatbot) return jsonError("Could not load the duplicated chatbot.", 500);

  return NextResponse.json(
    { ok: true, chatbot: toChatbotRow(chatbot) },
    { status: 201 },
  );
}
