-- One unpublished draft per flow. Existing flows have no draft row, which means
-- their live state is also their draft until the first builder change.
CREATE TABLE "FlowDraft" (
    "flowId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "triggerType" "FlowTriggerType" NOT NULL DEFAULT 'none',
    "triggerName" TEXT NOT NULL DEFAULT '',
    "triggerDescription" TEXT NOT NULL DEFAULT '',
    "triggerParameters" JSONB NOT NULL DEFAULT '[]',
    "entryKey" TEXT,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FlowDraft_pkey" PRIMARY KEY ("flowId")
);

ALTER TABLE "FlowDraft"
ADD CONSTRAINT "FlowDraft_flowId_fkey"
FOREIGN KEY ("flowId") REFERENCES "Flow"("id") ON DELETE CASCADE ON UPDATE CASCADE;
