-- CreateEnum
CREATE TYPE "WorkflowKeywordMode" AS ENUM ('contains', 'exact');

-- AlterEnum
ALTER TYPE "WorkflowTriggerType" ADD VALUE 'keyword';

-- AlterTable
ALTER TABLE "Workflow" ADD COLUMN     "keywordMode" "WorkflowKeywordMode" NOT NULL DEFAULT 'contains',
ADD COLUMN     "keywords" JSONB NOT NULL DEFAULT '[]';

-- AlterTable
ALTER TABLE "WorkflowRun" ADD COLUMN     "pendingFields" JSONB NOT NULL DEFAULT '[]';
