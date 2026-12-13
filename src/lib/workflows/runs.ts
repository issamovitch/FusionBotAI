import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import {
  TEST_CHANNEL,
  type ContactRunRow,
  type RunDetail,
  type RunFilters,
  type RunListRow,
} from "@/lib/workflows/diagnostics";
import type { WorkflowRunStatus } from "@/lib/workflows/types";

const DAY_MS = 86_400_000;
export const DEFAULT_RUN_LOG_RETENTION_DAYS = 30;

const RUN_STATUSES: readonly WorkflowRunStatus[] = [
  "running",
  "waiting",
  "completed",
  "failed",
  "cancelled",
];

const RUN_SELECT = {
  id: true,
  status: true,
  startedAt: true,
  completedAt: true,
  endReason: true,
  workflow: { select: { name: true } },
  contact: {
    select: { id: true, firstName: true, lastName: true, visitorId: true },
  },
} as const;

type RunRecord = Prisma.WorkflowRunGetPayload<{ select: typeof RUN_SELECT }>;

function durationMs(startedAt: Date, completedAt: Date | null): number | null {
  return completedAt ? Math.max(0, completedAt.getTime() - startedAt.getTime()) : null;
}

function toRunRow(row: RunRecord): RunListRow {
  return {
    id: row.id,
    workflowName: row.workflow.name,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    durationMs: durationMs(row.startedAt, row.completedAt),
    endReason: row.endReason,
    contact: {
      id: row.contact.id,
      firstName: row.contact.firstName,
      lastName: row.contact.lastName,
      visitorId: row.contact.visitorId,
    },
  };
}

// ---------------------------------------------------------------------------
// Retention
// ---------------------------------------------------------------------------

/**
 * How long workflow runs and their step logs are kept. One config value, a
 * single daily cleanup; never tied to a migration.
 */
export function runLogRetentionDays(): number {
  const raw = Number.parseInt(
    process.env.WORKFLOW_RUN_LOG_RETENTION_DAYS ?? "",
    10,
  );
  if (!Number.isFinite(raw)) return DEFAULT_RUN_LOG_RETENTION_DAYS;
  return Math.min(365, Math.max(1, raw));
}

let lastCleanupAt = 0;
let cleanupRunning = false;

/**
 * Fire-and-forget cleanup, throttled to once per day per server process.
 * Deleting a run cascades its RunLog rows; expired test-chat messages go too.
 */
export async function maybeCleanupWorkflowLogs(): Promise<void> {
  const now = Date.now();
  if (cleanupRunning || now - lastCleanupAt < DAY_MS) return;

  cleanupRunning = true;
  lastCleanupAt = now;
  const cutoff = new Date(now - runLogRetentionDays() * DAY_MS);

  try {
    await db.workflowRun.deleteMany({
      where: { startedAt: { lt: cutoff } },
    });
    await db.message.deleteMany({
      where: { channel: TEST_CHANNEL, createdAt: { lt: cutoff } },
    });
  } catch (error) {
    console.warn(
      "[workflows] Could not clean up old run logs:",
      error instanceof Error ? error.message : "unknown error",
    );
  } finally {
    cleanupRunning = false;
  }
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

function parseDate(value: string | undefined): Date | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function parseStatus(value: string | undefined): WorkflowRunStatus | null {
  return RUN_STATUSES.find((status) => status === value) ?? null;
}

/** Runs of one bot, newest first. Test-chat runs never appear here. */
export async function listRuns(
  botId: string,
  filters: RunFilters = {},
): Promise<RunListRow[]> {
  const from = parseDate(filters.from);
  const to = parseDate(filters.to);
  const status = parseStatus(filters.status);

  const startedAt: Prisma.DateTimeFilter = {};
  if (from) startedAt.gte = from;
  if (to) {
    // A date-only "to" includes the whole day.
    const end = new Date(to);
    if (/^\d{4}-\d{2}-\d{2}$/.test(filters.to ?? "")) {
      end.setHours(23, 59, 59, 999);
    }
    startedAt.lte = end;
  }

  const rows = await db.workflowRun.findMany({
    where: {
      botId,
      channel: { not: TEST_CHANNEL },
      ...(filters.workflowId ? { workflowId: filters.workflowId } : {}),
      ...(status ? { status } : {}),
      ...(from || to ? { startedAt } : {}),
    },
    orderBy: { startedAt: "desc" },
    take: 100,
    select: RUN_SELECT,
  });

  return rows.map(toRunRow);
}

export async function getRun(
  botId: string,
  runId: string,
): Promise<RunDetail | null> {
  const row = await db.workflowRun.findFirst({
    where: { id: runId, botId },
    select: {
      ...RUN_SELECT,
      logs: {
        orderBy: { createdAt: "asc" },
        select: {
          id: true,
          stepKey: true,
          stepType: true,
          input: true,
          output: true,
          error: true,
          createdAt: true,
        },
      },
    },
  });
  if (!row) return null;

  return {
    run: toRunRow(row),
    logs: row.logs.map((entry) => ({
      id: entry.id,
      stepKey: entry.stepKey,
      stepType: entry.stepType,
      input: entry.input,
      output: entry.output,
      error: entry.error,
      createdAt: entry.createdAt.toISOString(),
    })),
  };
}

/** Runs shown on a contact page, with a link to each timeline. */
export async function listContactRuns(
  contactId: string,
): Promise<ContactRunRow[]> {
  const rows = await db.workflowRun.findMany({
    where: { contactId, channel: { not: TEST_CHANNEL } },
    orderBy: { startedAt: "desc" },
    take: 50,
    select: {
      id: true,
      status: true,
      startedAt: true,
      completedAt: true,
      workflow: { select: { name: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    workflowName: row.workflow.name,
    status: row.status,
    startedAt: row.startedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
    durationMs: durationMs(row.startedAt, row.completedAt),
  }));
}
