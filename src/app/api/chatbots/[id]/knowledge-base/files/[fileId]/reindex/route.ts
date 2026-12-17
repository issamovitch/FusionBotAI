import { after, NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { knowledgeBaseAccess } from "@/lib/knowledge/access";
import {
  markKnowledgeFileProcessing,
  processKnowledgeFile,
} from "@/lib/knowledge/process";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; fileId: string }> };

/** Marks one file Processing and re-indexes it in the background. */
export async function POST(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, fileId } = await params;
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

  const existing = await db.knowledgeFile.findFirst({
    where: { id: fileId, botId },
    select: { id: true },
  });
  if (!existing) return jsonError("File not found", 404);

  const file = await markKnowledgeFileProcessing(existing.id);
  if (!file) return jsonError("File not found", 404);

  after(() => processKnowledgeFile(existing.id));
  return NextResponse.json({ ok: true, file });
}
