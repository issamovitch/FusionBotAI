import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import {
  chatbotConfigSchema,
  chatbotSchema,
  firstIssue,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Admin: any chatbot. Agency: only its own. Anything else is a 404. */
async function findVisibleChatbot(
  user: { id: string; role: "admin" | "agency" },
  id: string,
) {
  if (user.role === "admin") {
    return db.bot.findUnique({ where: { id }, select: CHATBOT_SELECT });
  }

  return db.bot.findFirst({
    where: { id, agencyId: user.id },
    select: CHATBOT_SELECT,
  });
}

/**
 * Edits a chatbot. Sends either the short form (name/description/owner) or the
 * full settings payload (which includes `welcomeMessage`).
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const existing = await findVisibleChatbot(auth.user, id);
  if (!existing) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const isSettings =
    typeof body === "object" && body !== null && "welcomeMessage" in body;

  if (isSettings) {
    const parsed = chatbotConfigSchema.safeParse(body);
    if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);
    const data = parsed.data;

    const chatbot = await db.bot.update({
      where: { id: existing.id },
      data: {
        name: data.name,
        welcomeMessage: data.welcomeMessage,
        language: data.language,
        dialect: data.dialect ? data.dialect : null,
        model: data.model,
        // A blank key keeps the stored one; the secret is never sent back.
        ...(data.apiKey ? { apiKey: data.apiKey } : {}),
        instructions: data.instructions || null,
        fallbackMessage: data.fallbackMessage,
        temperature: data.temperature,
        maxOutputTokens: data.maxOutputTokens,
        messageHistoryLength: data.messageHistoryLength,
        ...(data.avatarUrl ? { avatarUrl: data.avatarUrl } : {}),
      },
      select: CHATBOT_SELECT,
    });

    return NextResponse.json({ ok: true, chatbot: toChatbotRow(chatbot) });
  }

  const parsed = chatbotSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  let agencyId = existing.agencyId;

  if (auth.user.role === "admin" && parsed.data.agencyId) {
    const agency = await db.user.findFirst({
      where: { id: parsed.data.agencyId, role: "agency" },
      select: { id: true },
    });
    if (!agency) return jsonError("That user does not exist.", 400);
    agencyId = agency.id;
  }

  const chatbot = await db.bot.update({
    where: { id: existing.id },
    data: {
      name: parsed.data.name,
      systemPrompt: parsed.data.description || null,
      agencyId,
    },
    select: CHATBOT_SELECT,
  });

  return NextResponse.json({ ok: true, chatbot: toChatbotRow(chatbot) });
}

/** Deletes the chatbot and its dependants (schema cascades). */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const existing = await findVisibleChatbot(auth.user, id);
  if (!existing) return jsonError("Chatbot not found", 404);

  await db.bot.delete({ where: { id: existing.id } });

  return NextResponse.json({ ok: true, deleted: existing.name });
}
