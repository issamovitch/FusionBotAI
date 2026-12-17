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

/** Number of top chunks fetched per search (before threshold filtering). */
export const KB_SEARCH_LIMIT = 5;

/**
 * Minimum cosine similarity (0–1) for a chunk to be added to the AI context.
 * Scores differ between embedding models, so each provider has its own default.
 */
export const KB_RELEVANCE_THRESHOLDS: Record<
  KnowledgeEmbeddingProvider,
  number
> = {
  openai: 0.35,
  gemini: 0.45,
  zai: 0.4,
};

export function knowledgeRelevanceThreshold(provider: string): number {
  if (
    provider === "openai" ||
    provider === "gemini" ||
    provider === "zai"
  ) {
    return KB_RELEVANCE_THRESHOLDS[provider];
  }
  return 0.4;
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
