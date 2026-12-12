-- The dashboard now offers exactly one model per provider. Bots keep their
-- provider and move to that provider's model; bots without a provider get the
-- overall cheapest model (OpenAI GPT-6 Luna).
UPDATE "Bot"
SET "aiProvider" = 'gemini',
    "model" = 'gemini-3.5-flash-lite',
    "updatedAt" = NOW()
WHERE "aiProvider" = 'gemini'
  AND "model" IS DISTINCT FROM 'gemini-3.5-flash-lite';

UPDATE "Bot"
SET "aiProvider" = 'openai',
    "model" = 'gpt-6-luna',
    "updatedAt" = NOW()
WHERE "aiProvider" = 'openai'
  AND "model" IS DISTINCT FROM 'gpt-6-luna';

UPDATE "Bot"
SET "aiProvider" = 'openai',
    "model" = 'gpt-6-luna',
    "updatedAt" = NOW()
WHERE "aiProvider" IS NULL
   OR "aiProvider" NOT IN ('gemini', 'openai');
