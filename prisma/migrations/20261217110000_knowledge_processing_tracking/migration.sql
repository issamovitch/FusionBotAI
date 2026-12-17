-- Track Knowledge Base processing start time and attempt count for stuck-file recovery.

ALTER TABLE "KnowledgeFile"
  ADD COLUMN "processingStartedAt" TIMESTAMP(3),
  ADD COLUMN "processingAttempts" INTEGER NOT NULL DEFAULT 0;
