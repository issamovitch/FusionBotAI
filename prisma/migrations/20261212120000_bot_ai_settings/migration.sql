-- Per-bot AI provider/model, encrypted agency keys and model labels.

-- A bot without an explicit choice now uses the .env defaults.
ALTER TABLE "Bot" ALTER COLUMN "model" DROP DEFAULT;
ALTER TABLE "Bot" ALTER COLUMN "model" DROP NOT NULL;
UPDATE "Bot" SET "model" = NULL WHERE "model" = 'gemini-3.5-flash';

ALTER TABLE "Bot" ADD COLUMN "aiProvider" TEXT;
ALTER TABLE "Bot" ADD COLUMN "apiKeyProvider" TEXT;
ALTER TABLE "Bot" ADD COLUMN "lastAiError" TEXT;
ALTER TABLE "Bot" ADD COLUMN "lastAiErrorAt" TIMESTAMP(3);

-- Which model answered each assistant message.
ALTER TABLE "Message" ADD COLUMN "aiModel" TEXT;
