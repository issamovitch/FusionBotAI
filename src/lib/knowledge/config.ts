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
