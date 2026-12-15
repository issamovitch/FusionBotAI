-- Canvas coordinates for the Start (trigger) node, live and draft.
ALTER TABLE "Flow" ADD COLUMN "startX" DOUBLE PRECISION;
ALTER TABLE "Flow" ADD COLUMN "startY" DOUBLE PRECISION;
ALTER TABLE "FlowDraft" ADD COLUMN "startX" DOUBLE PRECISION;
ALTER TABLE "FlowDraft" ADD COLUMN "startY" DOUBLE PRECISION;
