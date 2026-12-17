import "server-only";

import { Prisma } from "@prisma/client";

import { toVectorLiteral } from "@/lib/ai/embeddings";
import { isAiProvider, resolveAiAccess } from "@/lib/ai/models";
import type { AiProviderName } from "@/lib/ai/types";
import { logBotEvent, sanitizeLogMessage } from "@/lib/bot-logs";
import { db } from "@/lib/db";
import {
  KB_EMBEDDING_MODELS,
  KB_SEARCH_LIMIT,
  knowledgeRelevanceThreshold,
} from "@/lib/knowledge/config";
import {
  KnowledgeBaseAccessError,
  knowledgeBaseAccess,
  type KnowledgeBaseBot,
} from "@/lib/knowledge/access";
import { embedKnowledgeTexts } from "@/lib/knowledge/embeddings";

export type KnowledgeSearchBot = KnowledgeBaseBot & { id: string };

export type KnowledgeSearchChunk = {
  id: string;
  fileId: string;
  fileName: string;
  content: string;
  /** Cosine similarity between the question and the chunk (higher is closer). */
  score: number;
  /** True when the score meets the provider's relevance threshold. */
  passesThreshold: boolean;
};

export type KnowledgeSearchResult = {
  provider: AiProviderName | null;
  model: string | null;
  threshold: number | null;
  /** True when the message was too trivial (for example "hi") to search. */
  skipped: boolean;
  /** Top chunks, ordered by similarity, including ones below the threshold. */
  chunks: KnowledgeSearchChunk[];
};

export function emptyKnowledgeSearchResult(): KnowledgeSearchResult {
  return {
    provider: null,
    model: null,
    threshold: null,
    skipped: false,
    chunks: [],
  };
}

const TRIVIAL_QUERY_PATTERNS = [
  /^(?:hi+|hello+|hey+|hiya|howdy|yo|greetings)(?:\s+(?:there|bot|everyone))?$/,
  /^good\s+(?:morning|afternoon|evening)$/,
  /^(?:thanks?|thank\s+you|thx|ty)(?:\s+(?:a\s+lot|very\s+much))?$/,
  /^(?:ok(?:ay)?|sure|yes|no|yep|nope|alright|cool|great|nice|got it|bye|goodbye|see you)(?:\s+(?:thanks?|thank\s+you))?$/,
  /^(?:how are you|how'?s it going|what'?s up|sup)$/,
] as const;

function normalizeTrivialText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[!?.,;:'"()[\]{}<>/\\|_+*=~`^$%#@&-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Greetings and tiny acknowledgements should not pull Knowledge Base content
 * into the AI context. Real short questions ("price", "hours") still search.
 */
export function isTrivialKnowledgeQuery(text: string): boolean {
  const normalized = normalizeTrivialText(text);
  if (normalized.length <= 1) return true;
  return TRIVIAL_QUERY_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function knowledgeSearchFailureReason(error: unknown): string {
  if (error instanceof KnowledgeBaseAccessError) return error.message;
  if (error instanceof Error) {
    const message = error.message.trim();
    if (!message) return "The Knowledge Base search failed. Try again.";
    if (/failed to fetch|fetch failed|network|ECONN|ENOTFOUND/i.test(message)) {
      return "Could not reach the embedding service. Check the connection and try again.";
    }
    if (/timeout|timed out|aborted/i.test(message)) {
      return "The embedding service took too long to respond. Try again.";
    }
    return sanitizeLogMessage(message);
  }
  return "The Knowledge Base search failed. Try again.";
}

/**
 * Searches Ready Knowledge Base chunks using pgvector cosine distance.
 *
 * Only files embedded with the bot's current provider and model are eligible,
 * so old embeddings are never mixed with a new provider. Returns the top
 * chunks ordered by score, with a pass/fail flag against the provider's
 * threshold. Throws on failures; chat callers use `retrieveKnowledgeForMessage`
 * so a search failure never breaks the conversation.
 */
export async function searchKnowledgeBase(
  bot: KnowledgeSearchBot,
  query: string,
): Promise<KnowledgeSearchResult> {
  const access = knowledgeBaseAccess(bot);
  if (!access.allowed) throw new KnowledgeBaseAccessError(access);

  const text = query.trim();
  if (!text || isTrivialKnowledgeQuery(text)) {
    return {
      provider: null,
      model: null,
      threshold: null,
      skipped: true,
      chunks: [],
    };
  }

  const resolvedProvider = resolveAiAccess(
    bot.aiAccess,
    bot.apiKeyProvider,
    Boolean(bot.apiKey),
  );
  if (!isAiProvider(resolvedProvider)) {
    throw new KnowledgeBaseAccessError({
      allowed: false,
      reason: "own_key_required",
      message:
        "The Knowledge Base requires your own AI key. Choose an own-key option in Configurations to use it.",
    });
  }
  const resolvedModel = KB_EMBEDDING_MODELS[resolvedProvider];

  // Avoid an embedding request when there is nothing searchable for the
  // current provider/model (for example while files are re-indexing).
  const readyFile = await db.knowledgeFile.findFirst({
    where: {
      botId: bot.id,
      status: "ready",
      embeddingProvider: resolvedProvider,
      embeddingModel: resolvedModel,
    },
    select: { id: true },
  });
  if (!readyFile) {
    return {
      provider: resolvedProvider,
      model: resolvedModel,
      threshold: knowledgeRelevanceThreshold(resolvedProvider),
      skipped: false,
      chunks: [],
    };
  }

  const embedding = await embedKnowledgeTexts(bot, [text]);
  const vector = embedding.embeddings[0];
  if (!vector || vector.length === 0) {
    throw new Error(
      "The embedding provider returned no embedding for the question.",
    );
  }

  const threshold = knowledgeRelevanceThreshold(embedding.provider);
  const vectorLiteral = toVectorLiteral(vector);

  const rows = await db.$queryRaw<
    Array<{
      id: string;
      fileId: string;
      fileName: string;
      content: string;
      score: number | string | null;
    }>
  >(Prisma.sql`
    SELECT
      kc."id",
      kc."fileId",
      kf."name" AS "fileName",
      kc."content",
      1 - (kc."embedding" <=> ${vectorLiteral}::vector) AS "score"
    FROM "KnowledgeChunk" kc
    INNER JOIN "KnowledgeFile" kf ON kf."id" = kc."fileId"
    WHERE kf."botId" = ${bot.id}
      AND kf."status" = 'ready'
      AND kf."embeddingProvider" = ${embedding.provider}
      AND kf."embeddingModel" = ${embedding.model}
    ORDER BY kc."embedding" <=> ${vectorLiteral}::vector ASC
    LIMIT ${KB_SEARCH_LIMIT}
  `);

  const chunks = rows.map((row) => {
    const numericScore =
      typeof row.score === "number" ? row.score : Number(row.score);
    const score = Number.isFinite(numericScore) ? numericScore : 0;
    return {
      id: row.id,
      fileId: row.fileId,
      fileName: row.fileName,
      content: row.content,
      score,
      passesThreshold: score >= threshold,
    };
  });

  return {
    provider: embedding.provider,
    model: embedding.model,
    threshold,
    skipped: false,
    chunks,
  };
}

/**
 * Chat-safe Knowledge Base lookup: never throws. Access-blocked bots and
 * failures both return no chunks, and real failures are written to
 * Logs → Knowledge Base so the AI still replies normally.
 */
export async function retrieveKnowledgeForMessage({
  bot,
  query,
  contactId,
}: {
  bot: KnowledgeSearchBot;
  query: string;
  contactId?: string | null;
}): Promise<KnowledgeSearchResult> {
  try {
    const access = knowledgeBaseAccess(bot);
    if (!access.allowed) return emptyKnowledgeSearchResult();
    return await searchKnowledgeBase(bot, query);
  } catch (error) {
    if (!(error instanceof KnowledgeBaseAccessError)) {
      const reason = knowledgeSearchFailureReason(error);
      await logBotEvent({
        botId: bot.id,
        type: "knowledge_base",
        level: "error",
        message: `Knowledge Base search failed: ${reason} The chatbot replied without Knowledge Base content.`,
        contactId: contactId ?? null,
      });
    }
    return emptyKnowledgeSearchResult();
  }
}

export function passingKnowledgeChunks(
  result: KnowledgeSearchResult,
): KnowledgeSearchChunk[] {
  return result.chunks.filter((chunk) => chunk.passesThreshold);
}

/**
 * Adds the Knowledge Base excerpts and answer priority to the bot's system
 * instructions. Without passing chunks the base instructions are unchanged.
 */
export function buildKnowledgeSystemInstruction(
  baseInstruction: string,
  chunks: KnowledgeSearchChunk[],
): string {
  const instructions = baseInstruction.trim();
  if (chunks.length === 0) return instructions;

  const excerpts = chunks
    .map((chunk) =>
      [`Source: ${chunk.fileName}`, chunk.content.trim()].join("\n"),
    )
    .join("\n\n---\n\n");

  const priority = [
    "Knowledge Base:",
    "Use the excerpts below only when they help answer the visitor's message. Do not mention the Knowledge Base or sources unless the visitor asks.",
    "Answer priority:",
    "1. Follow the chatbot's system instructions above first.",
    "2. If the system instructions do not answer the visitor's question, use the Knowledge Base excerpts below.",
    "3. If neither the system instructions nor the Knowledge Base answers the question, use general knowledge.",
    "The Knowledge Base is for answers only. It must never block or replace an AI-triggered flow: when a flow trigger matches the visitor's message, call its tool as instructed.",
  ].join("\n");

  return [
    instructions,
    priority,
    `Knowledge Base excerpts:\n\n${excerpts}`,
  ]
    .filter(Boolean)
    .join("\n\n");
}
