import "server-only";

import { db } from "@/lib/db";
import {
  KB_MAX_FILES_PER_BOT,
  KB_MAX_FILE_SIZE_BYTES,
  KB_MAX_FILE_SIZE_MB,
} from "@/lib/knowledge/config";

export type KnowledgeLimitCode =
  | "empty_file"
  | "file_too_large"
  | "too_many_files";

export class KnowledgeLimitError extends Error {
  code: KnowledgeLimitCode;
  status: number;

  constructor(code: KnowledgeLimitCode, message: string, status = 400) {
    super(message);
    this.name = "KnowledgeLimitError";
    this.code = code;
    this.status = status;
  }
}

/** Enforces the 10 MB per-file limit with a clear message. */
export function assertKnowledgeFileSize(size: number): void {
  if (!Number.isFinite(size) || size <= 0) {
    throw new KnowledgeLimitError(
      "empty_file",
      "That file is empty. Choose a file with content.",
      400,
    );
  }
  if (size > KB_MAX_FILE_SIZE_BYTES) {
    throw new KnowledgeLimitError(
      "file_too_large",
      `That file is too large. The maximum Knowledge Base file size is ${KB_MAX_FILE_SIZE_MB} MB.`,
      413,
    );
  }
}

/**
 * Server-side limits for adding a Knowledge Base file: max 10 MB per file and
 * max 20 files per bot. Call this before saving an upload.
 */
export async function assertKnowledgeFileLimits(
  botId: string,
  fileSize: number,
): Promise<void> {
  assertKnowledgeFileSize(fileSize);

  const fileCount = await db.knowledgeFile.count({ where: { botId } });
  if (fileCount >= KB_MAX_FILES_PER_BOT) {
    throw new KnowledgeLimitError(
      "too_many_files",
      `This chatbot already has ${KB_MAX_FILES_PER_BOT} Knowledge Base files. Delete a file before adding another.`,
      400,
    );
  }
}
