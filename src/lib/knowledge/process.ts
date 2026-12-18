import "server-only";

import { Prisma } from "@prisma/client";
import { randomUUID } from "node:crypto";

import { toVectorLiteral } from "@/lib/ai/embeddings";
import { logBotEvent, sanitizeLogMessage } from "@/lib/bot-logs";
import { db } from "@/lib/db";
import {
  KB_INDEX_VERSION,
  KB_VECTOR_DIMENSIONS,
  knowledgeFileKindFromName,
} from "@/lib/knowledge/config";
import {
  KnowledgeBaseAccessError,
  knowledgeBaseAccess,
} from "@/lib/knowledge/access";
import { chunkKnowledgeText } from "@/lib/knowledge/chunk";
import { embedKnowledgeTexts } from "@/lib/knowledge/embeddings";
import {
  KnowledgeExtractionError,
  extractKnowledgeText,
} from "@/lib/knowledge/extract";
import {
  KNOWLEDGE_FILE_SELECT,
  toKnowledgeFileRow,
  type KnowledgeFileRow,
} from "@/lib/knowledge/rows";
import { readKnowledgeUpload } from "@/lib/knowledge/storage";

const INSERT_BATCH_SIZE = 100;
export const STUCK_PROCESSING_MS = 10 * 60 * 1000;
export const PROCESSING_INTERRUPTED_MESSAGE =
  "Processing was interrupted. Click Re-index to try again.";

function plainFailureReason(error: unknown): string {
  if (error instanceof KnowledgeExtractionError) return error.message;
  if (error instanceof KnowledgeBaseAccessError) return error.message;

  if (error instanceof Error) {
    const message = error.message.trim();
    if (!message) return "The file could not be processed.";
    if (/failed to fetch|fetch failed|network|ECONN|ENOTFOUND/i.test(message)) {
      return "The embedding service could not be reached. Check the connection and try again.";
    }
    if (/timeout|timed out|aborted/i.test(message)) {
      return "The embedding service took too long to respond. Try again.";
    }
    if (/returned \d+ embedding dimensions/i.test(message)) {
      return "The embedding provider returned an unexpected embedding size. Check the selected AI provider and key.";
    }
    if (/returned .* embeddings for/i.test(message)) {
      return "The embedding provider returned an unexpected result. Try re-indexing the file.";
    }
    return message.slice(0, 400);
  }

  return "The file could not be processed.";
}

export async function markKnowledgeFileProcessing(
  fileId: string,
): Promise<KnowledgeFileRow | null> {
  const updated = await db.knowledgeFile.updateMany({
    where: { id: fileId },
    data: {
      status: "processing",
      error: null,
      processedAt: null,
      processingStartedAt: new Date(),
      processingAttempts: 1,
    },
  });
  if (updated.count === 0) return null;
  const row = await db.knowledgeFile.findUnique({
    where: { id: fileId },
    select: KNOWLEDGE_FILE_SELECT,
  });
  return row ? toKnowledgeFileRow(row) : null;
}

export async function markBotKnowledgeFilesProcessing(
  botId: string,
): Promise<number> {
  const updated = await db.knowledgeFile.updateMany({
    where: { botId },
    data: {
      status: "processing",
      error: null,
      processedAt: null,
      processingStartedAt: new Date(),
      processingAttempts: 1,
    },
  });
  return updated.count;
}

/**
 * Finds ready files for a bot (or every bot when omitted) that were indexed
 * with an older chunking/keyword format and marks them Processing. Returns
 * the file ids that were actually claimed so callers can start processing.
 */
export async function requeueOutdatedKnowledgeFiles(
  botId?: string,
): Promise<string[]> {
  const outdated = await db.knowledgeFile.findMany({
    where: {
      ...(botId ? { botId } : {}),
      status: "ready",
      indexVersion: { lt: KB_INDEX_VERSION },
    },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });

  const claimedIds: string[] = [];
  for (const file of outdated) {
    const updated = await db.knowledgeFile.updateMany({
      where: {
        id: file.id,
        status: "ready",
        indexVersion: { lt: KB_INDEX_VERSION },
      },
      data: {
        status: "processing",
        error: null,
        processedAt: null,
        processingStartedAt: new Date(),
        processingAttempts: 1,
      },
    });
    if (updated.count > 0) claimedIds.push(file.id);
  }
  return claimedIds;
}

/**
 * Extracts, chunks, embeds and saves one Knowledge Base file. Intended to run
 * in the background via Next `after()`, never inside the upload request.
 */
export async function processKnowledgeFile(fileId: string): Promise<void> {
  const file = await db.knowledgeFile.findUnique({
    where: { id: fileId },
    select: {
      id: true,
      botId: true,
      name: true,
      storageName: true,
    },
  });
  if (!file) return;

  try {
    const bot = await db.bot.findUnique({
      where: { id: file.botId },
      select: {
        id: true,
        aiAccess: true,
        aiProvider: true,
        apiKey: true,
        apiKeyProvider: true,
        agency: { select: { plan: true } },
      },
    });
    if (!bot) throw new Error("The chatbot could not be found.");

    const access = knowledgeBaseAccess(bot);
    if (!access.allowed) throw new KnowledgeBaseAccessError(access);

    const kind = knowledgeFileKindFromName(file.name);
    if (!kind) {
      throw new KnowledgeExtractionError(
        "This file type is not supported. Use PDF, DOCX or TXT.",
      );
    }

    let bytes: Uint8Array;
    try {
      bytes = await readKnowledgeUpload(file.botId, file.storageName);
    } catch {
      throw new Error(
        "The uploaded file could not be read. Try uploading it again.",
      );
    }

    const text = await extractKnowledgeText(kind, bytes);
    if (!text.trim()) {
      throw new KnowledgeExtractionError("No text found in this file");
    }

    const chunks = chunkKnowledgeText(text);
    if (chunks.length === 0) {
      throw new KnowledgeExtractionError("No text found in this file");
    }

    const embedding = await embedKnowledgeTexts(bot, chunks);
    if (embedding.embeddings.length !== chunks.length) {
      throw new Error(
        `The embedding provider returned ${embedding.embeddings.length} embeddings for ${chunks.length} chunks.`,
      );
    }
    if (embedding.dimensions !== KB_VECTOR_DIMENSIONS) {
      throw new Error(
        `The embedding provider returned ${embedding.dimensions} dimensions; expected ${KB_VECTOR_DIMENSIONS}.`,
      );
    }

    await db.$transaction(
      async (tx) => {
        await tx.knowledgeChunk.deleteMany({ where: { fileId } });

        for (let start = 0; start < chunks.length; start += INSERT_BATCH_SIZE) {
          const batch = chunks.slice(start, start + INSERT_BATCH_SIZE);
          const rows = batch.map((content, batchIndex) => {
            const chunkIndex = start + batchIndex;
            const vector = embedding.embeddings[chunkIndex];
            return Prisma.sql`(
              ${randomUUID()},
              ${fileId},
              ${chunkIndex},
              ${content},
              ${toVectorLiteral(vector)}::vector,
              NOW()
            )`;
          });
          await tx.$executeRaw(Prisma.sql`
            INSERT INTO "KnowledgeChunk" ("id", "fileId", "chunkIndex", "content", "embedding", "createdAt")
            VALUES ${Prisma.join(rows)}
          `);
        }

        await tx.knowledgeFile.update({
          where: { id: fileId },
          data: {
            status: "ready",
            error: null,
            chunkCount: chunks.length,
            indexVersion: KB_INDEX_VERSION,
            embeddingProvider: embedding.provider,
            embeddingModel: embedding.model,
            processedAt: new Date(),
            processingStartedAt: null,
          },
        });
      },
      { timeout: 120_000, maxWait: 10_000 },
    );
  } catch (error) {
    const reason = sanitizeLogMessage(plainFailureReason(error));
    const updated = await db.knowledgeFile
      .updateMany({
        where: { id: fileId },
        data: {
          status: "failed",
          error: reason,
          chunkCount: 0,
          embeddingProvider: null,
          embeddingModel: null,
          processedAt: new Date(),
          processingStartedAt: null,
        },
      })
      .catch(() => ({ count: 0 }));

    if (updated.count > 0) {
      await db.knowledgeChunk.deleteMany({ where: { fileId } }).catch(() => undefined);
      await logBotEvent({
        botId: file.botId,
        type: "knowledge_base",
        level: "error",
        message: `Knowledge Base file “${file.name}” failed: ${reason}`,
      });
    }
  }
}

/** Processes every file currently attached to a bot, oldest first. */
export async function processBotKnowledgeFiles(botId: string): Promise<void> {
  const files = await db.knowledgeFile.findMany({
    where: { botId },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  for (const file of files) {
    await processKnowledgeFile(file.id);
  }
}

/**
 * Recovers files left on Processing for more than 10 minutes (for example
 * after a server restart). The first time a file is requeued it gets one more
 * attempt; if it is stuck again, it is marked Failed and logged.
 */
export async function recoverStuckKnowledgeFiles(
  now: Date = new Date(),
): Promise<{ requeuedIds: string[]; failedCount: number }> {
  const cutoff = new Date(now.getTime() - STUCK_PROCESSING_MS);
  const stuckFiles = await db.knowledgeFile.findMany({
    where: {
      status: "processing",
      OR: [
        { processingStartedAt: { lte: cutoff } },
        { processingStartedAt: null, updatedAt: { lte: cutoff } },
      ],
    },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      botId: true,
      name: true,
      processingAttempts: true,
    },
  });

  const requeuedIds: string[] = [];
  let failedCount = 0;

  for (const file of stuckFiles) {
    if (file.processingAttempts < 2) {
      const updated = await db.knowledgeFile.updateMany({
        where: { id: file.id, status: "processing" },
        data: {
          status: "processing",
          error: null,
          processedAt: null,
          processingStartedAt: now,
          processingAttempts: 2,
        },
      });
      if (updated.count > 0) requeuedIds.push(file.id);
      continue;
    }

    const updated = await db.knowledgeFile.updateMany({
      where: { id: file.id, status: "processing" },
      data: {
        status: "failed",
        error: PROCESSING_INTERRUPTED_MESSAGE,
        chunkCount: 0,
        embeddingProvider: null,
        embeddingModel: null,
        processedAt: now,
        processingStartedAt: null,
      },
    });
    if (updated.count > 0) {
      failedCount += 1;
      await db.knowledgeChunk
        .deleteMany({ where: { fileId: file.id } })
        .catch(() => undefined);
      await logBotEvent({
        botId: file.botId,
        type: "knowledge_base",
        level: "error",
        message: `Knowledge Base file “${file.name}” failed: ${PROCESSING_INTERRUPTED_MESSAGE}`,
      });
    }
  }

  return { requeuedIds, failedCount };
}
