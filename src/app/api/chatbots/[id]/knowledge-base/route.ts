import { after, NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { knowledgeBaseAccess } from "@/lib/knowledge/access";
import {
  KB_MAX_FILES_PER_BOT,
  KB_MAX_FILE_SIZE_BYTES,
  KB_MAX_FILE_SIZE_MB,
} from "@/lib/knowledge/config";
import {
  processKnowledgeFile,
  recoverStuckKnowledgeFiles,
  requeueOutdatedKnowledgeFiles,
} from "@/lib/knowledge/process";
import {
  KNOWLEDGE_FILE_SELECT,
  toKnowledgeFileRow,
} from "@/lib/knowledge/rows";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Lists Knowledge Base access, files and limits for one chatbot. */
export async function GET(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: {
      aiAccess: true,
      aiProvider: true,
      apiKey: true,
      apiKeyProvider: true,
      agency: { select: { plan: true } },
    },
  });
  if (!bot) return jsonError("Chatbot not found", 404);

  // Requeue files stuck in Processing after an interrupted background run.
  const recovery = await recoverStuckKnowledgeFiles();
  for (const stuckId of recovery.requeuedIds) {
    after(() => processKnowledgeFile(stuckId));
  }

  // Re-index files created before the current chunking/keyword format.
  const outdatedIds = await requeueOutdatedKnowledgeFiles(botId);
  for (const outdatedId of outdatedIds) {
    after(() => processKnowledgeFile(outdatedId));
  }

  const files = await db.knowledgeFile.findMany({
    where: { botId },
    orderBy: { createdAt: "desc" },
    select: KNOWLEDGE_FILE_SELECT,
  });

  return NextResponse.json({
    access: knowledgeBaseAccess(bot),
    files: files.map(toKnowledgeFileRow),
    limits: {
      maxFiles: KB_MAX_FILES_PER_BOT,
      maxFileSizeBytes: KB_MAX_FILE_SIZE_BYTES,
      maxFileSizeMb: KB_MAX_FILE_SIZE_MB,
    },
  });
}
