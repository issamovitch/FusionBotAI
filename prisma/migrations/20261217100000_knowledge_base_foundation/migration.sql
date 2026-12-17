-- Knowledge Base foundation: uploaded files and their 1024-dimension chunks.

CREATE EXTENSION IF NOT EXISTS "vector";

CREATE TABLE "KnowledgeFile" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "storageName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'processing',
    "error" TEXT,
    "chunkCount" INTEGER NOT NULL DEFAULT 0,
    "embeddingProvider" TEXT,
    "embeddingModel" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "processedAt" TIMESTAMP(3),

    CONSTRAINT "KnowledgeFile_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "KnowledgeChunk" (
    "id" TEXT NOT NULL,
    "fileId" TEXT NOT NULL,
    "chunkIndex" INTEGER NOT NULL,
    "content" TEXT NOT NULL,
    "embedding" vector(1024) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "KnowledgeChunk_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "KnowledgeFile_botId_idx" ON "KnowledgeFile"("botId");
CREATE INDEX "KnowledgeFile_botId_status_idx" ON "KnowledgeFile"("botId", "status");
CREATE INDEX "KnowledgeFile_botId_embeddingProvider_idx" ON "KnowledgeFile"("botId", "embeddingProvider");
CREATE UNIQUE INDEX "KnowledgeChunk_fileId_chunkIndex_key" ON "KnowledgeChunk"("fileId", "chunkIndex");
CREATE INDEX "KnowledgeChunk_fileId_idx" ON "KnowledgeChunk"("fileId");

ALTER TABLE "KnowledgeFile"
  ADD CONSTRAINT "KnowledgeFile_botId_fkey"
  FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "KnowledgeChunk"
  ADD CONSTRAINT "KnowledgeChunk_fileId_fkey"
  FOREIGN KEY ("fileId") REFERENCES "KnowledgeFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
