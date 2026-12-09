-- Feature 2 is new: the table has no meaningful rows yet, and the old
-- `ctransaction` unique constraint cannot be mapped to the new event key.
DELETE FROM "JvzooTxn";

-- DropIndex
DROP INDEX "JvzooTxn_ctransaction_key";

-- AlterTable
ALTER TABLE "JvzooTxn" ADD COLUMN     "ctransreceipt" TEXT NOT NULL DEFAULT '',
ADD COLUMN     "eventKey" TEXT NOT NULL,
ADD COLUMN     "message" TEXT,
ADD COLUMN     "plan" "Plan",
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'received',
ADD COLUMN     "userId" TEXT,
ADD COLUMN     "verified" BOOLEAN NOT NULL DEFAULT false,
ALTER COLUMN "ctransaction" SET DEFAULT '',
ALTER COLUMN "cproditem" SET DEFAULT '',
ALTER COLUMN "ccustemail" SET DEFAULT '';

-- CreateIndex
CREATE UNIQUE INDEX "JvzooTxn_eventKey_key" ON "JvzooTxn"("eventKey");

-- CreateIndex
CREATE INDEX "JvzooTxn_ctransaction_idx" ON "JvzooTxn"("ctransaction");

-- CreateIndex
CREATE INDEX "JvzooTxn_createdAt_idx" ON "JvzooTxn"("createdAt");
