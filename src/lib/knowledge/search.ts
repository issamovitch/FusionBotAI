import "server-only";

import { Prisma } from "@prisma/client";

import { toVectorLiteral } from "@/lib/ai/embeddings";
import { isAiProvider, resolveAiAccess } from "@/lib/ai/models";
import type { AiProviderName } from "@/lib/ai/types";
import { logBotEvent, sanitizeLogMessage } from "@/lib/bot-logs";
import { db } from "@/lib/db";
import {
  KB_EMBEDDING_MODELS,
  KB_KEYWORD_CANDIDATE_LIMIT,
  KB_RRF_K,
  KB_SEARCH_LIMIT,
  KB_VECTOR_CANDIDATE_LIMIT,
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
  vectorScore: number;
  /** Position in the top vector matches (1-based), or null if not in that list. */
  vectorRank: number | null;
  /** Position in the top keyword matches (1-based), or null when no keyword match. */
  keywordRank: number | null;
  /** ts_rank_cd keyword score, or null when the chunk was not a keyword match. */
  keywordScore: number | null;
  /** Reciprocal Rank Fusion score across the vector and keyword lists. */
  rrfScore: number;
  /** Final merged position after RRF (1-based). */
  rank: number;
  /**
   * True when the chunk would be sent to the AI. Vector-only matches must meet
   * the provider's threshold floor; any keyword match skips the threshold.
   */
  passesThreshold: boolean;
};

export type KnowledgeSearchResult = {
  provider: AiProviderName | null;
  model: string | null;
  threshold: number | null;
  /**
   * Top merged chunks after RRF, including chunks below the threshold floor
   * (those have passesThreshold false and are not sent to the AI).
   */
  chunks: KnowledgeSearchChunk[];
};

function numericValue(value: number | string | bigint | null | undefined): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  if (typeof value === "bigint") return Number(value);
  if (typeof value === "string") {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  return 0;
}

/**
 * Creates a tsquery with OR between every lexeme. Lexemes come from
 * to_tsvector('simple', ...), so they are already normalized tokens.
 */
function buildOrTsQuery(lexemes: string[]): string {
  return lexemes
    .map((lexeme) => `'${lexeme.replace(/\\/g, "\\\\").replace(/'/g, "''")}'`)
    .join(" | ");
}

export function emptyKnowledgeSearchResult(): KnowledgeSearchResult {
  return {
    provider: null,
    model: null,
    threshold: null,
    chunks: [],
  };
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
 * Hybrid Knowledge Base search over Ready chunks: pgvector cosine search plus
 * Postgres full-text keyword search ('simple' config), fused with Reciprocal
 * Rank Fusion.
 *
 * Only files embedded with the bot's current provider and model are eligible,
 * so old embeddings are never mixed with a new provider. Each arm returns its
 * top candidates; keyword terms that appear in more than half of the bot's
 * searchable chunks are ignored so common words do not match everything.
 * The threshold floor applies only to vector-only results; keyword matches
 * always pass. Throws on failures; chat callers use
 * `retrieveKnowledgeForMessage` so a search failure never breaks the chat.
 */
export async function searchKnowledgeBase(
  bot: KnowledgeSearchBot,
  query: string,
): Promise<KnowledgeSearchResult> {
  const access = knowledgeBaseAccess(bot);
  if (!access.allowed) throw new KnowledgeBaseAccessError(access);

  const text = query.trim();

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

  // Vector arm: top candidates by cosine distance, before threshold filtering.
  const vectorPromise = db.$queryRaw<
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
    LIMIT ${KB_VECTOR_CANDIDATE_LIMIT}
  `);

  // Keyword arm preparation: get the visitor's lexemes and how many of the
  // bot's searchable chunks contain each one. Words present in more than half
  // the chunks are ignored.
  const termStatsPromise = db.$queryRaw<
    Array<{
      lexeme: string;
      totalChunks: number | string | bigint | null;
      chunkFrequency: number | string | bigint | null;
    }>
  >(Prisma.sql`
    WITH corpus AS (
      SELECT kc."id", kc."contentTsv"
      FROM "KnowledgeChunk" kc
      INNER JOIN "KnowledgeFile" kf ON kf."id" = kc."fileId"
      WHERE kf."botId" = ${bot.id}
        AND kf."status" = 'ready'
        AND kf."embeddingProvider" = ${embedding.provider}
        AND kf."embeddingModel" = ${embedding.model}
    ),
    terms AS (
      SELECT DISTINCT t.lexeme AS lexeme
      FROM unnest(
        tsvector_to_array(to_tsvector('simple', ${text}::text))
      ) AS t(lexeme)
    )
    SELECT
      terms.lexeme,
      (SELECT count(*)::int FROM corpus) AS "totalChunks",
      (
        SELECT count(*)::int
        FROM corpus c
        WHERE c."contentTsv" @@ plainto_tsquery('simple', terms.lexeme)
      ) AS "chunkFrequency"
    FROM terms
    WHERE terms.lexeme <> ''
  `);

  const [vectorRows, termRows] = await Promise.all([
    vectorPromise,
    termStatsPromise,
  ]);

  const totalChunks =
    termRows.length > 0 ? numericValue(termRows[0].totalChunks) : 0;
  const allowedLexemes = termRows
    .filter((row) => {
      const frequency = numericValue(row.chunkFrequency);
      return (
        totalChunks > 0 &&
        row.lexeme.trim().length > 0 &&
        frequency * 2 <= totalChunks
      );
    })
    .map((row) => row.lexeme);

  let keywordRows: Array<{
    id: string;
    fileId: string;
    fileName: string;
    content: string;
    keywordScore: number | string | null;
    vectorScore: number | string | null;
  }> = [];

  if (allowedLexemes.length > 0) {
    const tsQuery = buildOrTsQuery(allowedLexemes);
    keywordRows = await db.$queryRaw<
      Array<{
        id: string;
        fileId: string;
        fileName: string;
        content: string;
        keywordScore: number | string | null;
        vectorScore: number | string | null;
      }>
    >(Prisma.sql`
      SELECT
        kc."id",
        kc."fileId",
        kf."name" AS "fileName",
        kc."content",
        ts_rank_cd(kc."contentTsv", q."query") AS "keywordScore",
        1 - (kc."embedding" <=> ${vectorLiteral}::vector) AS "vectorScore"
      FROM "KnowledgeChunk" kc
      INNER JOIN "KnowledgeFile" kf ON kf."id" = kc."fileId"
      CROSS JOIN (SELECT to_tsquery('simple', ${tsQuery}::text) AS "query") q
      WHERE kf."botId" = ${bot.id}
        AND kf."status" = 'ready'
        AND kf."embeddingProvider" = ${embedding.provider}
        AND kf."embeddingModel" = ${embedding.model}
        AND kc."contentTsv" @@ q."query"
      ORDER BY ts_rank_cd(kc."contentTsv", q."query") DESC, kc."id" ASC
      LIMIT ${KB_KEYWORD_CANDIDATE_LIMIT}
    `);
  }

  type MergedChunk = Omit<KnowledgeSearchChunk, "rank" | "passesThreshold">;
  const merged = new Map<string, MergedChunk>();

  vectorRows.forEach((row, index) => {
    const rank = index + 1;
    merged.set(row.id, {
      id: row.id,
      fileId: row.fileId,
      fileName: row.fileName,
      content: row.content,
      vectorScore: numericValue(row.score),
      vectorRank: rank,
      keywordRank: null,
      keywordScore: null,
      rrfScore: 1 / (KB_RRF_K + rank),
    });
  });

  keywordRows.forEach((row, index) => {
    const rank = index + 1;
    const contribution = 1 / (KB_RRF_K + rank);
    const keywordScore = numericValue(row.keywordScore);
    const existing = merged.get(row.id);
    if (existing) {
      existing.keywordRank = rank;
      existing.keywordScore = keywordScore;
      existing.rrfScore += contribution;
      return;
    }
    merged.set(row.id, {
      id: row.id,
      fileId: row.fileId,
      fileName: row.fileName,
      content: row.content,
      vectorScore: numericValue(row.vectorScore),
      vectorRank: null,
      keywordRank: rank,
      keywordScore,
      rrfScore: contribution,
    });
  });

  const sorted = [...merged.values()].sort(
    (a, b) =>
      b.rrfScore - a.rrfScore ||
      b.vectorScore - a.vectorScore ||
      (b.keywordScore ?? 0) - (a.keywordScore ?? 0) ||
      a.id.localeCompare(b.id),
  );

  const chunks: KnowledgeSearchChunk[] = sorted
    .slice(0, KB_SEARCH_LIMIT)
    .map((chunk, index) => ({
      ...chunk,
      rank: index + 1,
      passesThreshold:
        chunk.keywordRank !== null || chunk.vectorScore >= threshold,
    }));

  return {
    provider: embedding.provider,
    model: embedding.model,
    threshold,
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
    "Use the excerpts below only when they help answer the visitor's message. If an excerpt does not answer the visitor's question, ignore it. Do not mention the Knowledge Base or sources unless the visitor asks.",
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
