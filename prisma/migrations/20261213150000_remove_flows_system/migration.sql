-- Remove the workflow/flows system, custom contact attributes and rich message
-- blocks. Chat goes back to plain-text AI answers; historical message content
-- stays in `Message.content` (only the structured `parts` column is dropped).

-- Dashboard test-chat contacts (and their messages) are not real visitors.
DELETE FROM "Contact" WHERE "channel" = 'test';

-- Flows: step logs, runs, steps, then the flows themselves.
DROP TABLE IF EXISTS "RunLog";
DROP TABLE IF EXISTS "WorkflowRun";
DROP TABLE IF EXISTS "WorkflowStep";
DROP TABLE IF EXISTS "Workflow";

-- Custom contact attributes (the "Variables" tab) and link-preview cache.
DROP TABLE IF EXISTS "ContactAttribute";
DROP TABLE IF EXISTS "LinkPreview";

-- Rich blocks and flow-written custom field values.
ALTER TABLE "Message" DROP COLUMN IF EXISTS "parts";
ALTER TABLE "Contact" DROP COLUMN IF EXISTS "customFields";

-- Flow enums.
DROP TYPE IF EXISTS "WorkflowTriggerType";
DROP TYPE IF EXISTS "WorkflowKeywordMode";
DROP TYPE IF EXISTS "WorkflowStepType";
DROP TYPE IF EXISTS "WorkflowRunStatus";
