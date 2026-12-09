-- Contacts gain a channel; identity becomes (bot, channel, visitor).
ALTER TABLE "Contact" ADD COLUMN "channel" TEXT NOT NULL DEFAULT 'web';

DROP INDEX "Contact_botId_visitorId_key";
CREATE UNIQUE INDEX "Contact_botId_channel_visitorId_key" ON "Contact"("botId", "channel", "visitorId");

-- Messages now belong to a contact directly (the Conversation table is gone).
-- Safe to recreate: there were no conversations, messages or leads.
DROP TABLE "Message";

ALTER TABLE "Lead" DROP CONSTRAINT "Lead_conversationId_fkey";
ALTER TABLE "Lead" DROP COLUMN "conversationId";

DROP TABLE "Conversation";

CREATE TABLE "Message" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "channel" TEXT NOT NULL DEFAULT 'web',
    "role" "MessageRole" NOT NULL,
    "content" TEXT NOT NULL,
    "parts" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Message_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Message_contactId_createdAt_idx" ON "Message"("contactId", "createdAt");
CREATE INDEX "Message_botId_idx" ON "Message"("botId");

ALTER TABLE "Message"
    ADD CONSTRAINT "Message_contactId_fkey"
    FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Message"
    ADD CONSTRAINT "Message_botId_fkey"
    FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
