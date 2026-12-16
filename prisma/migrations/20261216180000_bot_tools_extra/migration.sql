-- Allowed domains, active flag, business hours and proactive greeting.

ALTER TABLE "Bot"
  ADD COLUMN "active" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "allowedDomains" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "businessHours" JSONB NOT NULL DEFAULT '{}',
  ADD COLUMN "proactiveGreeting" JSONB NOT NULL DEFAULT '{}';
