-- Tools tab: widget menu config, signed demo magic links, and bot logs.

ALTER TABLE "Bot"
  ADD COLUMN "menuConfig" JSONB NOT NULL DEFAULT '{}';

CREATE TABLE "MagicLink" (
  "id" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "targetUrl" TEXT NOT NULL,
  "token" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastOpenedAt" TIMESTAMP(3),

  CONSTRAINT "MagicLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "MagicLink_token_key" ON "MagicLink"("token");
CREATE INDEX "MagicLink_botId_idx" ON "MagicLink"("botId");
CREATE INDEX "MagicLink_createdAt_idx" ON "MagicLink"("createdAt");

ALTER TABLE "MagicLink"
  ADD CONSTRAINT "MagicLink_botId_fkey"
  FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "BotLog" (
  "id" TEXT NOT NULL,
  "botId" TEXT NOT NULL,
  "level" TEXT NOT NULL DEFAULT 'error',
  "type" TEXT NOT NULL,
  "message" TEXT NOT NULL,
  "flowId" TEXT,
  "flowName" TEXT,
  "nodeKey" TEXT,
  "nodeLabel" TEXT,
  "contactId" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "BotLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BotLog_botId_createdAt_idx" ON "BotLog"("botId", "createdAt");
CREATE INDEX "BotLog_botId_type_idx" ON "BotLog"("botId", "type");
CREATE INDEX "BotLog_createdAt_idx" ON "BotLog"("createdAt");

ALTER TABLE "BotLog"
  ADD CONSTRAINT "BotLog_botId_fkey"
  FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
