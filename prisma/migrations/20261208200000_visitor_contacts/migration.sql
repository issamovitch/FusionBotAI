-- Visitor tracking: one contact row per (bot, visitorId).

CREATE TABLE "Contact" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "visitorId" TEXT NOT NULL,
    "firstSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeen" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,
    "country" TEXT,
    "name" TEXT,
    "email" TEXT,

    CONSTRAINT "Contact_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Contact_botId_visitorId_key" ON "Contact"("botId", "visitorId");
CREATE INDEX "Contact_botId_lastSeen_idx" ON "Contact"("botId", "lastSeen");

ALTER TABLE "Contact"
    ADD CONSTRAINT "Contact_botId_fkey"
    FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Conversation" ADD COLUMN "contactId" TEXT;
CREATE INDEX "Conversation_contactId_idx" ON "Conversation"("contactId");

ALTER TABLE "Conversation"
    ADD CONSTRAINT "Conversation_contactId_fkey"
    FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE SET NULL ON UPDATE CASCADE;
