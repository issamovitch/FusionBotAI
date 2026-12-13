-- Flows foundation: the flow graph, triggers, variables, per-bot Stripe key,
-- rich message payloads and contact tags/handoff state.

-- CreateEnum
CREATE TYPE "FlowTriggerType" AS ENUM ('none', 'conversation_start', 'ai');

-- CreateEnum
CREATE TYPE "FlowStepType" AS ENUM (
  'text', 'image', 'gif', 'video', 'audio', 'file', 'link', 'buttons',
  'quick_replies', 'card', 'carousel', 'list', 'embed', 'typing_delay',
  'condition', 'ai', 'set_variable', 'api_request', 'run_flow',
  'update_contact', 'send_email', 'handoff', 'stripe_checkout'
);

-- CreateTable
CREATE TABLE "Flow" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "triggerType" "FlowTriggerType" NOT NULL DEFAULT 'none',
    "triggerName" TEXT NOT NULL DEFAULT '',
    "triggerDescription" TEXT NOT NULL DEFAULT '',
    "triggerParameters" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Flow_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FlowStep" (
    "id" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" "FlowStepType" NOT NULL,
    "position" INTEGER NOT NULL DEFAULT 0,
    "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "y" DOUBLE PRECISION NOT NULL DEFAULT 0,
    "config" JSONB NOT NULL DEFAULT '{}',
    "nextKey" TEXT,
    "branches" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlowStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactAttribute" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "type" TEXT NOT NULL DEFAULT 'text',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactAttribute_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ContactAttributeValue" (
    "id" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "attributeId" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContactAttributeValue_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotVariable" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "value" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotVariable_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "LinkPreview" (
    "url" TEXT NOT NULL,
    "title" TEXT,
    "description" TEXT,
    "imageUrl" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "LinkPreview_pkey" PRIMARY KEY ("url")
);

-- AlterTable
ALTER TABLE "Bot" ADD COLUMN "stripeSecretKey" TEXT;

-- AlterTable
ALTER TABLE "Contact"
  ADD COLUMN "tags" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "handoffAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Message" ADD COLUMN "payload" JSONB;

-- CreateIndex
CREATE INDEX "Flow_botId_idx" ON "Flow"("botId");

-- CreateIndex
CREATE INDEX "Flow_botId_triggerType_idx" ON "Flow"("botId", "triggerType");

-- CreateIndex
CREATE UNIQUE INDEX "FlowStep_flowId_key_key" ON "FlowStep"("flowId", "key");

-- CreateIndex
CREATE INDEX "FlowStep_flowId_idx" ON "FlowStep"("flowId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactAttribute_botId_key_key" ON "ContactAttribute"("botId", "key");

-- CreateIndex
CREATE INDEX "ContactAttribute_botId_idx" ON "ContactAttribute"("botId");

-- CreateIndex
CREATE UNIQUE INDEX "ContactAttributeValue_contactId_attributeId_key" ON "ContactAttributeValue"("contactId", "attributeId");

-- CreateIndex
CREATE INDEX "ContactAttributeValue_attributeId_idx" ON "ContactAttributeValue"("attributeId");

-- CreateIndex
CREATE UNIQUE INDEX "BotVariable_botId_key_key" ON "BotVariable"("botId", "key");

-- CreateIndex
CREATE INDEX "BotVariable_botId_idx" ON "BotVariable"("botId");

-- CreateIndex
CREATE INDEX "LinkPreview_fetchedAt_idx" ON "LinkPreview"("fetchedAt");

-- AddForeignKey
ALTER TABLE "Flow" ADD CONSTRAINT "Flow_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FlowStep" ADD CONSTRAINT "FlowStep_flowId_fkey" FOREIGN KEY ("flowId") REFERENCES "Flow"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactAttribute" ADD CONSTRAINT "ContactAttribute_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactAttributeValue" ADD CONSTRAINT "ContactAttributeValue_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ContactAttributeValue" ADD CONSTRAINT "ContactAttributeValue_attributeId_fkey" FOREIGN KEY ("attributeId") REFERENCES "ContactAttribute"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotVariable" ADD CONSTRAINT "BotVariable_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
