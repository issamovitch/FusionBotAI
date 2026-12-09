-- Chatbot configuration columns for the dashboard.
ALTER TABLE "Bot"
  ADD COLUMN "language" TEXT NOT NULL DEFAULT 'en',
  ADD COLUMN "dialect" TEXT,
  ADD COLUMN "model" TEXT NOT NULL DEFAULT 'gemini-3.5-flash',
  ADD COLUMN "apiKey" TEXT,
  ADD COLUMN "instructions" TEXT,
  ADD COLUMN "fallbackMessage" TEXT NOT NULL DEFAULT 'Sorry, I didn''t get that. Could you rephrase your question?',
  ADD COLUMN "temperature" DOUBLE PRECISION NOT NULL DEFAULT 0.4,
  ADD COLUMN "maxOutputTokens" INTEGER NOT NULL DEFAULT 300,
  ADD COLUMN "messageHistoryLength" INTEGER NOT NULL DEFAULT 20;

-- Chatbots created from the dashboard stored their short description in
-- "systemPrompt"; keep it visible in the list after the split.
UPDATE "Bot"
SET "instructions" = "systemPrompt"
WHERE "sourceUrl" IS NULL AND "systemPrompt" IS NOT NULL;
