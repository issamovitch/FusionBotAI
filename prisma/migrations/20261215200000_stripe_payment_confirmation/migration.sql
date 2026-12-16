-- Stripe webhook endpoint configuration stored per bot (signing secret encrypted).
ALTER TABLE "Bot" ADD COLUMN "stripeWebhookId" TEXT;
ALTER TABLE "Bot" ADD COLUMN "stripeWebhookSecret" TEXT;

-- Checkout sessions created by the Stripe checkout node, used by /pay/cancel to
-- find the bot from session_id and verify the session with that bot's key.
CREATE TABLE "StripeCheckoutSession" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "contactId" TEXT NOT NULL,
    "flowId" TEXT NOT NULL,
    "nodeKey" TEXT NOT NULL,
    "cancelHandledAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeCheckoutSession_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StripeCheckoutSession_botId_idx" ON "StripeCheckoutSession"("botId");
CREATE INDEX "StripeCheckoutSession_contactId_idx" ON "StripeCheckoutSession"("contactId");

ALTER TABLE "StripeCheckoutSession"
ADD CONSTRAINT "StripeCheckoutSession_botId_fkey"
FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StripeCheckoutSession"
ADD CONSTRAINT "StripeCheckoutSession_contactId_fkey"
FOREIGN KEY ("contactId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Processed Stripe webhook event ids for exact-once side effects.
CREATE TABLE "StripeWebhookEvent" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StripeWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "StripeWebhookEvent_botId_idx" ON "StripeWebhookEvent"("botId");

ALTER TABLE "StripeWebhookEvent"
ADD CONSTRAINT "StripeWebhookEvent_botId_fkey"
FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
