-- Visual workflow builder: store each step's canvas position.
-- Positions are layout only; they are copied into the published snapshot so a
-- run keeps rendering the graph it started with.

ALTER TABLE "WorkflowStep"
  ADD COLUMN "x" DOUBLE PRECISION NOT NULL DEFAULT 0,
  ADD COLUMN "y" DOUBLE PRECISION NOT NULL DEFAULT 0;
