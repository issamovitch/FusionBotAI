import { after, NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { findOwnedBot } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { knowledgeBaseAccess } from "@/lib/knowledge/access";
import {
  KB_ALLOWED_FILE_LABEL,
  KB_MAX_FILE_SIZE_BYTES,
  KB_MAX_FILE_SIZE_MB,
  knowledgeFileKindFromName,
  knowledgeMimeForKind,
} from "@/lib/knowledge/config";
import {
  KnowledgeLimitError,
  assertKnowledgeFileLimits,
} from "@/lib/knowledge/limits";
import { processKnowledgeFile } from "@/lib/knowledge/process";
import {
  KNOWLEDGE_FILE_SELECT,
  toKnowledgeFileRow,
} from "@/lib/knowledge/rows";
import {
  deleteKnowledgeUpload,
  saveKnowledgeUpload,
  validateKnowledgeFileBytes,
} from "@/lib/knowledge/storage";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Uploads a PDF/DOCX/TXT file and starts background indexing. */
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

  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (
    Number.isFinite(contentLength) &&
    contentLength > KB_MAX_FILE_SIZE_BYTES + 1024 * 1024
  ) {
    return jsonError(
      `That file is too large. The maximum Knowledge Base file size is ${KB_MAX_FILE_SIZE_MB} MB.`,
      413,
    );
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("Invalid upload request.", 400);
  }

  const file = form.get("file");
  if (!file || typeof file === "string") {
    return jsonError("Choose a PDF, DOCX or TXT file to upload.", 400);
  }

  const rawName = (file.name || "file").trim();
  const displayName =
    rawName.split(/[\\/]/).filter(Boolean).pop()?.slice(0, 255) || "file";
  const kind = knowledgeFileKindFromName(displayName);
  if (!kind) {
    return jsonError(`Only ${KB_ALLOWED_FILE_LABEL} files are supported.`, 400);
  }

  try {
    await assertKnowledgeFileLimits(botId, file.size);
  } catch (error) {
    if (error instanceof KnowledgeLimitError) {
      return jsonError(error.message, error.status);
    }
    throw error;
  }

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("The upload could not be read. Please try again.", 400);
  }

  if (bytes.byteLength > KB_MAX_FILE_SIZE_BYTES) {
    return jsonError(
      `That file is too large. The maximum Knowledge Base file size is ${KB_MAX_FILE_SIZE_MB} MB.`,
      413,
    );
  }
  const validationError = validateKnowledgeFileBytes(kind, bytes);
  if (validationError) return jsonError(validationError, 400);

  let storageName: string;
  try {
    storageName = await saveKnowledgeUpload(botId, kind, bytes);
  } catch (error) {
    console.error(
      "[knowledge] Could not save upload:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("The file could not be saved. Please try again.", 500);
  }

  try {
    const created = await db.knowledgeFile.create({
      data: {
        botId,
        name: displayName,
        mime:
          typeof file.type === "string" && file.type.trim()
            ? file.type.trim()
            : knowledgeMimeForKind(kind),
        size: bytes.byteLength,
        storageName,
        status: "processing",
        processingStartedAt: new Date(),
        processingAttempts: 1,
      },
      select: KNOWLEDGE_FILE_SELECT,
    });

    after(() => processKnowledgeFile(created.id));

    return NextResponse.json(
      { ok: true, file: toKnowledgeFileRow(created) },
      { status: 201 },
    );
  } catch (error) {
    await deleteKnowledgeUpload(botId, storageName).catch(() => undefined);
    console.error(
      "[knowledge] Could not create file record:",
      error instanceof Error ? error.message : "unknown error",
    );
    return jsonError("The file could not be saved. Please try again.", 500);
  }
}
