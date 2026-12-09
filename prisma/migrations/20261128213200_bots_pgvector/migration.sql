-- CreateExtension
CREATE EXTENSION IF NOT EXISTS "vector";

-- AlterEnum
BEGIN;
CREATE TYPE "BotStatus_new" AS ENUM ('queued', 'crawling', 'ready', 'failed');
ALTER TABLE "public"."Bot" ALTER COLUMN "status" DROP DEFAULT;
ALTER TABLE "Bot" ALTER COLUMN "status" TYPE "BotStatus_new" USING ("status"::text::"BotStatus_new");
ALTER TYPE "BotStatus" RENAME TO "BotStatus_old";
ALTER TYPE "BotStatus_new" RENAME TO "BotStatus";
DROP TYPE "public"."BotStatus_old";
ALTER TABLE "Bot" ALTER COLUMN "status" SET DEFAULT 'queued';
COMMIT;

-- AlterTable
ALTER TABLE "Bot" ADD COLUMN     "chunksCount" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "crawlFinishedAt" TIMESTAMP(3),
ADD COLUMN     "crawlStartedAt" TIMESTAMP(3),
ADD COLUMN     "lastError" TEXT,
ADD COLUMN     "pagesCrawled" INTEGER NOT NULL DEFAULT 0,
ALTER COLUMN "status" SET DEFAULT 'queued';

-- CreateTable
CREATE TABLE "Chunk" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "embedding" vector(1536) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Chunk_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Chunk_botId_idx" ON "Chunk"("botId");

-- CreateIndex
CREATE INDEX "Bot_status_idx" ON "Bot"("status");

-- AddForeignKey
ALTER TABLE "Chunk" ADD CONSTRAINT "Chunk_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
