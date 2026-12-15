-- The Start node owns the explicit edge to the flow's entry step.
ALTER TABLE "Flow" ADD COLUMN "entryKey" TEXT;
