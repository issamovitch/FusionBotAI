import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { logBotEvent } from "@/lib/bot-logs";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { knowledgeBaseAccess } from "@/lib/knowledge/access";
import {
  knowledgeSearchFailureReason,
  searchKnowledgeBase,
} from "@/lib/knowledge/search";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Test-panel search: returns the top chunks with scores and pass/fail. */
export async function POST(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: {
      id: true,
      aiAccess: true,
      aiProvider: true,
      apiKey: true,
      apiKeyProvider: true,
      agency: { select: { plan: true } },
    },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  const access = knowledgeBaseAccess(bot);
  if (!access.allowed) return jsonError(access.message, 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request.", 400);
  }
  const rawQuestion =
    body && typeof body === "object" && !Array.isArray(body)
      ? (body as { question?: unknown }).question
      : undefined;
  const question = typeof rawQuestion === "string" ? rawQuestion.trim() : "";
  if (!question) return jsonError("Type a question first.", 400);
  if (question.length > 4000) {
    return jsonError("That question is too long (4000 characters max).", 400);
  }

  try {
    const result = await searchKnowledgeBase(bot, question);
    return NextResponse.json(result);
  } catch (error) {
    const reason = knowledgeSearchFailureReason(error);
    await logBotEvent({
      botId: bot.id,
      type: "knowledge_base",
      level: "error",
      message: `Knowledge Base search failed in the test panel: ${reason}`,
    });
    return jsonError(reason, 502);
  }
}
