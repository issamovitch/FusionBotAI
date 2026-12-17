export type KnowledgeFileRow = {
  id: string;
  botId: string;
  name: string;
  mime: string;
  size: number;
  status: string;
  error: string | null;
  chunkCount: number;
  embeddingProvider: string | null;
  embeddingModel: string | null;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
};

export type KnowledgeFileRecord = {
  id: string;
  botId: string;
  name: string;
  mime: string;
  size: number;
  status: string;
  error: string | null;
  chunkCount: number;
  embeddingProvider: string | null;
  embeddingModel: string | null;
  createdAt: Date;
  updatedAt: Date;
  processedAt: Date | null;
};

export const KNOWLEDGE_FILE_SELECT = {
  id: true,
  botId: true,
  name: true,
  mime: true,
  size: true,
  status: true,
  error: true,
  chunkCount: true,
  embeddingProvider: true,
  embeddingModel: true,
  createdAt: true,
  updatedAt: true,
  processedAt: true,
} as const;

export function toKnowledgeFileRow(file: KnowledgeFileRecord): KnowledgeFileRow {
  return {
    id: file.id,
    botId: file.botId,
    name: file.name,
    mime: file.mime,
    size: file.size,
    status: file.status,
    error: file.error,
    chunkCount: file.chunkCount,
    embeddingProvider: file.embeddingProvider,
    embeddingModel: file.embeddingModel,
    createdAt: file.createdAt.toISOString(),
    updatedAt: file.updatedAt.toISOString(),
    processedAt: file.processedAt ? file.processedAt.toISOString() : null,
  };
}
