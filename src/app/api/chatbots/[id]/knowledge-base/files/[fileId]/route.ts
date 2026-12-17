import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { deleteKnowledgeUpload } from "@/lib/knowledge/storage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string; fileId: string }> };

/** Deletes a Knowledge Base file, its stored upload and all its chunks. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id, fileId } = await params;
  const botId = await findOwnedBot(auth.user, id);
  if (!botId) return jsonError("Chatbot not found", 404);

  const file = await db.knowledgeFile.findFirst({
    where: { id: fileId, botId },
    select: { id: true, storageName: true },
  });
  if (!file) return jsonError("File not found", 404);

  try {
    await deleteKnowledgeUpload(botId, file.storageName);
  } catch (error) {
    console.error(
      "[knowledge] Could not delete stored upload:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("Could not delete the stored file. Please try again.", 500);
  }

  await db.knowledgeFile.delete({ where: { id: file.id } });
  return NextResponse.json({ ok: true });
}
