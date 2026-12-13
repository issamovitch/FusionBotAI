-- Replace draft/publish versions with one saved copy per workflow.
--
-- Step snapshots and drafts are collapsed first: keep the saved draft
-- (version 0) when it exists, otherwise the latest published snapshot. Then the
-- version columns are dropped and the step uniqueness becomes per workflow.

-- 1. Keep exactly one copy of each flow's steps.
DELETE FROM "WorkflowStep" AS s
USING "Workflow" AS w
WHERE s."workflowId" = w."id"
  AND s."version" <> (
    CASE
      WHEN EXISTS (
        SELECT 1 FROM "WorkflowStep" AS d
        WHERE d."workflowId" = w."id" AND d."version" = 0
      ) THEN 0
      ELSE COALESCE(w."publishedVersion", 0)
    END
  );

-- 2. Drop the version constraints and columns.
DROP INDEX "WorkflowStep_workflowId_version_key_key";
DROP INDEX "WorkflowStep_workflowId_version_idx";

ALTER TABLE "WorkflowStep" DROP COLUMN "version";
ALTER TABLE "Workflow" DROP COLUMN "version";
ALTER TABLE "Workflow" DROP COLUMN "publishedVersion";
ALTER TABLE "Workflow" DROP COLUMN "publishedAt";
ALTER TABLE "WorkflowRun" DROP COLUMN "workflowVersion";

-- 3. One key per workflow is now globally unique.
CREATE UNIQUE INDEX "WorkflowStep_workflowId_key_key" ON "WorkflowStep"("workflowId", "key");
CREATE INDEX "WorkflowStep_workflowId_idx" ON "WorkflowStep"("workflowId");
