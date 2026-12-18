/** Shared Knowledge Base constants (safe for server and UI). */

export const KB_VECTOR_DIMENSIONS = 1024;

export const KB_MAX_FILE_SIZE_MB = 10;
export const KB_MAX_FILE_SIZE_BYTES = KB_MAX_FILE_SIZE_MB * 1024 * 1024;
export const KB_MAX_FILES_PER_BOT = 20;

export const KB_EMBEDDING_MODELS = {
  openai: "text-embedding-3-small",
  gemini: "gemini-embedding-001",
  zai: "embedding-3",
} as const;

export type KnowledgeEmbeddingProvider = keyof typeof KB_EMBEDDING_MODELS;

/**
 * Number of top chunks returned after hybrid search and RRF merging.
 * This is also the maximum number of chunks passed to the AI.
 */
export const KB_SEARCH_LIMIT = 5;

/** Candidate counts fetched from each search arm before RRF merging. */
export const KB_VECTOR_CANDIDATE_LIMIT = 20;
export const KB_KEYWORD_CANDIDATE_LIMIT = 20;

/** Standard Reciprocal Rank Fusion constant (1 / (k + rank)). */
export const KB_RRF_K = 60;

/** Chunking targets for extracted Knowledge Base text (~4 chars per token). */
export const KB_CHUNK_TARGET_TOKENS = 350;
export const KB_CHUNK_OVERLAP_TOKENS = 50;

/**
 * Version of the chunking + keyword indexing format. Bump this whenever the
 * stored chunks need to be rebuilt; older files are re-indexed automatically.
 */
export const KB_INDEX_VERSION = 1;

/**
 * Low cosine-similarity floor (0–1) for chunks found by vector search alone.
 * Keyword-matched chunks skip the floor. The AI decides whether the retrieved
 * excerpts answer the question, so keep these low and calibrate per provider
 * with the Knowledge Base test panel.
 */
export const KB_RELEVANCE_THRESHOLDS: Record<
  KnowledgeEmbeddingProvider,
  number
> = {
  openai: 0.2,
  gemini: 0.25,
  zai: 0.2,
};

export function knowledgeRelevanceThreshold(provider: string): number {
  if (
    provider === "openai" ||
    provider === "gemini" ||
    provider === "zai"
  ) {
    return KB_RELEVANCE_THRESHOLDS[provider];
  }
  return 0.2;
}

export type KnowledgeFileKind = "pdf" | "docx" | "txt";

export const KB_ALLOWED_FILE_LABEL = "PDF, DOCX and TXT";

export function knowledgeFileKindFromName(name: string): KnowledgeFileKind | null {
  const match = /\.([A-Za-z0-9]+)$/.exec(name.trim());
  const extension = match?.[1]?.toLowerCase() ?? "";
  if (extension === "pdf") return "pdf";
  if (extension === "docx") return "docx";
  if (extension === "txt") return "txt";
  return null;
}

export function knowledgeMimeForKind(kind: KnowledgeFileKind): string {
  if (kind === "pdf") return "application/pdf";
  if (kind === "docx") {
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  }
  return "text/plain";
}
