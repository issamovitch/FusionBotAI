-- Hybrid Knowledge Base search: generated full-text index on chunks and
-- index version tracking so existing files are re-indexed automatically.

ALTER TABLE "KnowledgeFile"
  ADD COLUMN "indexVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "KnowledgeChunk"
  ADD COLUMN "contentTsv" tsvector GENERATED ALWAYS AS (to_tsvector('simple'::regconfig, "content")) STORED;

CREATE INDEX "KnowledgeChunk_contentTsv_idx" ON "KnowledgeChunk" USING GIN ("contentTsv");
