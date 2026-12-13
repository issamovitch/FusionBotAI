/**
 * Test-chat and run-log contracts shared by the server and the dashboard.
 *
 * Everything here is pure: the same helpers build the "Why" panel in the
 * browser and the trace returned by the test-chat API, and the run-log pages
 * reuse the shapes without importing Prisma.
 */

import type { WorkflowBlock } from "@/lib/blocks/schema";
import type {
  WorkflowRunStatus,
  WorkflowTrigger,
} from "@/lib/workflows/types";

/**
 * Reserved contact channel for the dashboard test chat. Visitor chat rejects
 * it, so a real visitor can never write into (or read) test data.
 */
export const TEST_CHANNEL = "test";

/** The single reusable test contact of each bot. Matches VISITOR_ID_PATTERN. */
export const TEST_VISITOR_ID = "dashboard-test";

export type TestMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  blocks: WorkflowBlock[];
  createdAt: string;
  model?: string | null;
};

export type TestStepTrace = {
  stepKey: string | null;
  stepType: string | null;
  input: unknown;
  output: unknown;
  error: string | null;
  createdAt: string;
};

export type TestRunTrace = {
  id: string;
  workflowName: string;
  status: WorkflowRunStatus;
  trigger?: TestTrigger;
  keyword?: string;
  reason?: string;
  extracted: Record<string, string>;
  missing: string[];
  cancelled: boolean;
  cancelReason?: string;
  endReason?: string;
  provider?: string;
  model?: string;
  tokensIn: number;
  tokensOut: number;
  steps: TestStepTrace[];
};

export type TestTrigger =
  | WorkflowTrigger
  | "button"
  | "escape";

/** What the "Why" disclosure under one bot reply shows. */
export type TestTrace = {
  routed: boolean;
  stepKeys: string[];
  activeStepKey: string | null;
  provider?: string;
  model?: string;
  tokensIn: number;
  tokensOut: number;
  runs: TestRunTrace[];
};

/** Engine `RunLog` row, already serialized for the browser. */
export type TestTraceLog = {
  runId: string;
  stepKey: string | null;
  stepType: string | null;
  input: unknown;
  output: unknown;
  error: string | null;
  createdAt: string;
};

/** Engine `WorkflowRun` metadata for one run touched by a test turn. */
export type TestTraceRun = {
  id: string;
  workflowName: string;
  status: WorkflowRunStatus;
  endReason: string | null;
};

export type TraceAnswer = {
  provider?: string;
  model?: string;
  tokensIn: number;
  tokensOut: number;
};

const TRIGGERS: readonly TestTrigger[] = [
  "conversation_start",
  "keyword",
  "intent",
  "button",
  "escape",
];

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function asStringRecord(value: unknown): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    if (typeof entry === "string") output[key] = entry;
  }
  return output;
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function asTrigger(value: unknown): TestTrigger | undefined {
  return TRIGGERS.find((trigger) => trigger === value);
}

/**
 * Turns the rows written during one test turn into the explanation shown under
 * the bot reply. Runs are ordered as they happened (a "go to workflow" hop
 * starts a second run).
 */
export function buildTestTrace({
  logs,
  runs,
  activeStepKey = null,
  answer,
}: {
  logs: TestTraceLog[];
  runs: TestTraceRun[];
  activeStepKey?: string | null;
  answer?: TraceAnswer;
}): TestTrace {
  const runTraces: TestRunTrace[] = runs.map((run) => {
    const runLogs = logs
      .filter((entry) => entry.runId === run.id)
      .slice()
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

    const routing = runLogs.find((entry) => entry.stepKey === "routing");
    const routingOutput = asRecord(routing?.output);
    const cancelled = Boolean(routingOutput.cancelled);

    return {
      id: run.id,
      workflowName: run.workflowName,
      status: run.status,
      trigger: asTrigger(routingOutput.trigger),
      keyword: asText(routingOutput.keyword),
      reason: asText(routingOutput.reason),
      extracted: asStringRecord(routingOutput.extracted),
      missing: asStringArray(routingOutput.missing),
      cancelled,
      cancelReason: cancelled ? asText(routingOutput.reason) : undefined,
      endReason: run.endReason ?? undefined,
      provider: asText(routingOutput.provider),
      model: asText(routingOutput.model),
      tokensIn: Number(routingOutput.tokensIn) || 0,
      tokensOut: Number(routingOutput.tokensOut) || 0,
      steps: runLogs
        .filter((entry) => entry.stepKey !== "routing")
        .map((entry) => ({
          stepKey: entry.stepKey,
          stepType: entry.stepType,
          input: entry.input,
          output: entry.output,
          error: entry.error,
          createdAt: entry.createdAt,
        })),
    };
  });

  const stepKeys: string[] = [];
  for (const run of runTraces) {
    for (const step of run.steps) {
      if (step.stepKey && !stepKeys.includes(step.stepKey)) {
        stepKeys.push(step.stepKey);
      }
    }
  }

  const routed = runTraces.some((run) => run.trigger !== "escape");
  const first = runTraces[0];

  return {
    routed,
    stepKeys,
    activeStepKey,
    provider: first?.provider ?? answer?.provider,
    model: first?.model ?? answer?.model,
    tokensIn: first?.tokensIn || answer?.tokensIn || 0,
    tokensOut: first?.tokensOut || answer?.tokensOut || 0,
    runs: runTraces,
  };
}

/** One-line summary shown in the collapsed "Why" row. */
export function whyHeadline(trace: TestTrace): string {
  const routedRun = trace.runs.find((run) => run.trigger !== "escape");
  const cancelledRun = trace.runs.find(
    (run) => run.trigger === "escape" || run.cancelled,
  );
  const cancelText = cancelledRun ? triggerLabel(cancelledRun) : null;

  if (!routedRun) {
    if (cancelText) return cancelText;
    return trace.model
      ? `No workflow matched · answered by ${trace.model}`
      : "No workflow matched";
  }

  const label = `${routedRun.workflowName} · ${triggerLabel(routedRun)}`;
  return cancelText ? `${cancelText} → ${label}` : label;
}

export function triggerLabel(run: TestRunTrace): string {
  switch (run.trigger) {
    case "keyword":
      return run.keyword ? `Keyword “${run.keyword}”` : "Keyword";
    case "conversation_start":
      return "Conversation start";
    case "intent":
      return "AI intent";
    case "button":
      return "Button click";
    case "escape":
      return run.cancelReason ? `Cancelled · ${run.cancelReason}` : "Cancelled";
    default:
      return "Workflow";
  }
}

/** Graph path of one trace: the Start node plus every visited step in order. */
export function tracePath(trace: TestTrace | null): string[] {
  return trace?.stepKeys ?? [];
}

// ---------------------------------------------------------------------------
// Run logs
// ---------------------------------------------------------------------------

export type RunContact = {
  id: string;
  firstName: string | null;
  lastName: string | null;
  visitorId: string;
};

export type RunListRow = {
  id: string;
  workflowName: string;
  status: WorkflowRunStatus;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
  endReason: string | null;
  contact: RunContact;
};

export type RunLogEntry = {
  id: string;
  stepKey: string | null;
  stepType: string | null;
  input: unknown;
  output: unknown;
  error: string | null;
  createdAt: string;
};

export type RunDetail = {
  run: RunListRow;
  logs: RunLogEntry[];
};

export type RunFilters = {
  workflowId?: string;
  status?: string;
  from?: string;
  to?: string;
};

export type ContactRunRow = {
  id: string;
  workflowName: string;
  status: WorkflowRunStatus;
  startedAt: string;
  completedAt: string | null;
  durationMs: number | null;
};
