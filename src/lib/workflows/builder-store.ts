import "server-only";

import { Prisma } from "@prisma/client";
import type { Workflow } from "@prisma/client";
import type { z } from "zod";

import { db } from "@/lib/db";
import {
  autoLayout,
  triggerConflicts,
  type BuilderAttribute,
  type DraftStep,
  type TriggerPeer,
  type WorkflowDetail,
  type WorkflowSettings,
  type WorkflowSibling,
  type WorkflowSummary,
  validateDraft,
  type WorkflowIssue,
} from "@/lib/workflows/builder";
import type {
  patchWorkflowSchema,
  saveWorkflowSchema,
} from "@/lib/workflows/builder-schema";
import { parseRequiredFields } from "@/lib/workflows/required-fields";
import type {
  ConditionRule,
  StepBranches,
  WorkflowKeywordMode,
} from "@/lib/workflows/types";

type WorkflowRow = Workflow;

const STEP_SELECT = {
  key: true,
  type: true,
  position: true,
  x: true,
  y: true,
  config: true,
  nextKey: true,
  branches: true,
} as const;

type StepRecord = Prisma.WorkflowStepGetPayload<{ select: typeof STEP_SELECT }>;

function asRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asStringArray(value: Prisma.JsonValue | null): string[] {
  return Array.isArray(value)
    ? value.filter((entry): entry is string => typeof entry === "string")
    : [];
}

function asBranches(value: Prisma.JsonValue | null): StepBranches | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as { rules?: unknown; else?: unknown };

  const rules = Array.isArray(source.rules)
    ? source.rules
        .filter(
          (rule): rule is ConditionRule =>
            Boolean(rule) &&
            typeof rule === "object" &&
            typeof (rule as ConditionRule).variable === "string" &&
            typeof (rule as ConditionRule).operator === "string" &&
            typeof (rule as ConditionRule).next === "string",
        )
        .map((rule) => ({ ...rule }))
    : undefined;

  return {
    ...(rules ? { rules } : {}),
    ...(typeof source.else === "string" && source.else.trim()
      ? { else: source.else.trim() }
      : {}),
  };
}

function toDraftStep(row: StepRecord): DraftStep {
  return {
    key: row.key,
    type: row.type,
    position: row.position,
    x: row.x,
    y: row.y,
    config: asRecord(row.config),
    nextKey: row.nextKey,
    branches: asBranches(row.branches),
  };
}

function gotoTargets(steps: DraftStep[]): string[] {
  return steps
    .filter((step) => step.type === "goto")
    .map((step) => String(step.config.workflowId ?? "").trim())
    .filter(Boolean);
}

/**
 * Flows saved before the builder existed have no canvas coordinates, so they
 * would all stack on top of each other. Lay them out in memory; the next save
 * persists the positions.
 */
function withLayout(steps: DraftStep[]): DraftStep[] {
  if (steps.length === 0) return steps;
  if (steps.some((step) => step.x !== 0 || step.y !== 0)) return steps;

  const positions = autoLayout(steps);
  return steps.map((step) => ({
    ...step,
    x: positions[step.key]?.x ?? 0,
    y: positions[step.key]?.y ?? 0,
  }));
}

function settingsOf(row: WorkflowRow): WorkflowSettings {
  return {
    name: row.name,
    active: row.active,
    triggerType: row.triggerType,
    triggerDescription: row.triggerDescription,
    keywords: asStringArray(row.keywords),
    keywordMode: row.keywordMode,
    requiredFields: parseRequiredFields(row.requiredFields),
  };
}

/** Every saved step of the bot, grouped by workflow. */
async function loadSteps(
  workflowIds: string[],
): Promise<Map<string, DraftStep[]>> {
  const grouped = new Map<string, DraftStep[]>();
  if (workflowIds.length === 0) return grouped;

  const rows = await db.workflowStep.findMany({
    where: { workflowId: { in: workflowIds } },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: { ...STEP_SELECT, workflowId: true },
  });

  for (const row of rows) {
    const list = grouped.get(row.workflowId) ?? [];
    list.push(toDraftStep(row));
    grouped.set(row.workflowId, list);
  }
  return grouped;
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/** Trigger fields of every workflow of the bot, for conflict detection. */
async function triggerPeers(botId: string): Promise<TriggerPeer[]> {
  const rows = await db.workflow.findMany({
    where: { botId },
    select: {
      id: true,
      name: true,
      active: true,
      triggerType: true,
      triggerDescription: true,
      keywords: true,
      keywordMode: true,
    },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    active: row.active,
    triggerType: row.triggerType,
    triggerDescription: row.triggerDescription,
    keywords: asStringArray(row.keywords),
    keywordMode: row.keywordMode,
  }));
}

async function conflictsFor(botId: string): Promise<Map<string, string[]>> {
  return triggerConflicts(await triggerPeers(botId));
}

export async function listWorkflows(botId: string): Promise<WorkflowSummary[]> {
  const rows = await db.workflow.findMany({
    where: { botId },
    orderBy: [{ updatedAt: "desc" }],
  });

  const saved = await loadSteps(rows.map((row) => row.id));
  const conflicts = await conflictsFor(botId);

  return rows.map((row) => {
    const steps = saved.get(row.id) ?? [];

    return {
      id: row.id,
      name: row.name,
      triggerType: row.triggerType,
      triggerDescription: row.triggerDescription,
      keywords: asStringArray(row.keywords),
      keywordMode: row.keywordMode,
      active: row.active,
      stepCount: steps.length,
      updatedAt: row.updatedAt.toISOString(),
      gotoTargets: gotoTargets(steps),
      conflicts: conflicts.get(row.id) ?? [],
    };
  });
}

export async function getWorkflowDetail(
  botId: string,
  workflowId: string,
): Promise<WorkflowDetail | null> {
  const row = await db.workflow.findFirst({
    where: { id: workflowId, botId },
  });
  if (!row) return null;

  const steps = withLayout((await loadSteps([workflowId])).get(workflowId) ?? []);
  const settings = settingsOf(row);
  const conflicts = (await conflictsFor(botId)).get(workflowId) ?? [];

  return {
    ...settings,
    id: row.id,
    botId: row.botId,
    stepCount: steps.length,
    updatedAt: row.updatedAt.toISOString(),
    gotoTargets: gotoTargets(steps),
    conflicts,
    steps,
  };
}

export async function listSiblings(
  botId: string,
  excludeId?: string,
): Promise<WorkflowSibling[]> {
  return db.workflow.findMany({
    where: { botId, ...(excludeId ? { id: { not: excludeId } } : {}) },
    orderBy: { name: "asc" },
    select: { id: true, name: true },
  });
}

export async function listAttributes(botId: string): Promise<BuilderAttribute[]> {
  return db.contactAttribute.findMany({
    where: { botId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, key: true, type: true },
  });
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export async function createWorkflow(
  botId: string,
  input: { name: string; triggerType: WorkflowRow["triggerType"] },
): Promise<WorkflowDetail> {
  // A new flow starts empty: the first step the agency adds becomes the entry,
  // so no placeholder content or immediate validation noise.
  const workflow = await db.workflow.create({
    data: {
      botId,
      name: input.name,
      triggerType: input.triggerType,
      active: true,
    },
  });

  const detail = await getWorkflowDetail(botId, workflow.id).catch(
    async (error) => {
      // Never leave an empty workflow behind when the response cannot be
      // built (e.g. a server-side schema mismatch).
      await db.workflow
        .delete({ where: { id: workflow.id } })
        .catch(() => undefined);
      throw error;
    },
  );
  if (!detail) throw new Error("The workflow could not be loaded after creating it.");
  return detail;
}

type SaveWorkflowInput = z.infer<typeof saveWorkflowSchema>;

export type SaveResult =
  | { ok: true; detail: WorkflowDetail }
  | { ok: false; issues: WorkflowIssue[] };

/**
 * Replaces the single saved copy of a flow and makes it live immediately.
 *
 * The whole graph is validated first; nothing is written when there are
 * errors, so a broken flow can never answer a visitor.
 */
export async function saveWorkflow(
  botId: string,
  workflowId: string,
  input: SaveWorkflowInput,
): Promise<SaveResult | null> {
  const row = await db.workflow.findFirst({
    where: { id: workflowId, botId },
  });
  if (!row) return null;

  const steps = input.steps.map((step, index) => ({
    ...step,
    // Array order is the run order; index 0 is the starting step.
    position: index,
    nextKey: step.nextKey ?? null,
    branches: step.branches ?? null,
  }));

  const attributes = await listAttributes(botId);
  const siblings = await db.workflow.findMany({
    where: { botId, id: { not: workflowId } },
    select: {
      id: true,
      name: true,
      triggerType: true,
      triggerDescription: true,
      keywords: true,
      keywordMode: true,
      active: true,
    },
  });
  const siblingSteps = await loadSteps(siblings.map((entry) => entry.id));

  const issues = validateDraft({
    steps,
    settings: input,
    workflows: [
      ...siblings.map((entry) => ({
        id: entry.id,
        name: entry.name,
        triggerType: entry.triggerType,
        triggerDescription: entry.triggerDescription,
        keywords: asStringArray(entry.keywords),
        keywordMode: entry.keywordMode,
        active: entry.active,
        gotoTargets: gotoTargets(siblingSteps.get(entry.id) ?? []),
      })),
      {
        id: row.id,
        name: input.name,
        triggerType: input.triggerType,
        triggerDescription: input.triggerDescription,
        keywords: input.keywords,
        keywordMode: input.keywordMode,
        active: input.active,
        gotoTargets: gotoTargets(steps),
      },
    ],
    attributes,
    currentWorkflowId: workflowId,
  });

  if (issues.length > 0) return { ok: false, issues };

  await db.$transaction(async (tx) => {
    await tx.workflowStep.deleteMany({ where: { workflowId } });

    if (steps.length > 0) {
      await tx.workflowStep.createMany({
        data: steps.map((step) => ({
          workflowId,
          key: step.key,
          type: step.type,
          position: step.position,
          x: step.x,
          y: step.y,
          config: (step.config ?? {}) as Prisma.InputJsonValue,
          nextKey: step.nextKey ?? null,
          branches:
            step.branches === null || step.branches === undefined
              ? Prisma.DbNull
              : (step.branches as Prisma.InputJsonValue),
        })),
      });
    }

    await tx.workflow.update({
      where: { id: workflowId },
      data: {
        name: input.name,
        active: input.active,
        triggerType: input.triggerType,
        triggerDescription: input.triggerDescription,
        keywords: input.keywords as Prisma.InputJsonValue,
        keywordMode: input.keywordMode,
        requiredFields: input.requiredFields as unknown as Prisma.InputJsonValue,
      },
    });

    // Visitors mid-flow continue on the new graph. If the step a run is on was
    // removed, end that run safely instead of leaving it stuck.
    const savedKeys = steps.map((step) => step.key);
    const stale = await tx.workflowRun.findMany({
      where: {
        workflowId,
        status: { in: ["running", "waiting"] },
        currentStepKey: { not: null, notIn: savedKeys },
      },
      select: { id: true, currentStepKey: true },
    });

    if (stale.length > 0) {
      await tx.workflowRun.updateMany({
        where: { id: { in: stale.map((run) => run.id) } },
        data: {
          status: "cancelled",
          currentStepKey: null,
          endReason: "step_removed",
          completedAt: new Date(),
          lastActivityAt: new Date(),
        },
      });
      await tx.runLog.createMany({
        data: stale.map((run) => ({
          runId: run.id,
          stepKey: run.currentStepKey,
          error: "This step was removed when the flow was saved.",
          output: { trigger: "step_removed", reason: "step_removed" },
        })),
      });
    }
  });

  const detail = await getWorkflowDetail(botId, workflowId);
  if (!detail) throw new Error("The workflow could not be loaded after saving.");
  return { ok: true, detail };
}

export async function updateWorkflowSettings(
  botId: string,
  workflowId: string,
  patch: z.infer<typeof patchWorkflowSchema>,
): Promise<WorkflowDetail | null> {
  const existing = await db.workflow.findFirst({
    where: { id: workflowId, botId },
    select: { id: true },
  });
  if (!existing) return null;

  await db.workflow.update({
    where: { id: workflowId },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.active !== undefined ? { active: patch.active } : {}),
      ...(patch.triggerType !== undefined
        ? { triggerType: patch.triggerType }
        : {}),
      ...(patch.triggerDescription !== undefined
        ? { triggerDescription: patch.triggerDescription }
        : {}),
      ...(patch.keywords !== undefined
        ? { keywords: patch.keywords as Prisma.InputJsonValue }
        : {}),
      ...(patch.keywordMode !== undefined
        ? { keywordMode: patch.keywordMode as WorkflowKeywordMode }
        : {}),
      ...(patch.requiredFields !== undefined
        ? {
            requiredFields:
              patch.requiredFields as unknown as Prisma.InputJsonValue,
          }
        : {}),
    },
  });

  return getWorkflowDetail(botId, workflowId);
}

export async function duplicateWorkflow(
  botId: string,
  workflowId: string,
): Promise<WorkflowDetail | null> {
  const row = await db.workflow.findFirst({
    where: { id: workflowId, botId },
  });
  if (!row) return null;

  const source = withLayout((await loadSteps([workflowId])).get(workflowId) ?? []);

  const copy = await db.workflow.create({
    data: {
      botId,
      name: `${row.name} (copy)`.slice(0, 80),
      triggerType: row.triggerType,
      triggerDescription: row.triggerDescription,
      keywords: row.keywords as Prisma.InputJsonValue,
      keywordMode: row.keywordMode,
      requiredFields: row.requiredFields as Prisma.InputJsonValue,
      // The copy starts inactive so it never competes with the original until
      // the agency turns it on.
      active: false,
    },
  });

  if (source.length > 0) {
    await db.workflowStep.createMany({
      data: source.map((step) => ({
        workflowId: copy.id,
        key: step.key,
        type: step.type,
        position: step.position,
        x: step.x + 40,
        y: step.y + 40,
        config: step.config as Prisma.InputJsonValue,
        nextKey: step.nextKey,
        branches:
          step.branches === null
            ? Prisma.DbNull
            : (step.branches as Prisma.InputJsonValue),
      })),
    });
  }

  return getWorkflowDetail(botId, copy.id);
}

export async function deleteWorkflow(
  botId: string,
  workflowId: string,
): Promise<boolean> {
  const row = await db.workflow.findFirst({
    where: { id: workflowId, botId },
    select: { id: true },
  });
  if (!row) return false;
  await db.workflow.delete({ where: { id: workflowId } });
  return true;
}

// ---------------------------------------------------------------------------
// Custom attributes
// ---------------------------------------------------------------------------

const ATTRIBUTE_SELECT = {
  id: true,
  name: true,
  key: true,
  type: true,
} as const;

/** Stable JSON key derived from the display name: "Company size" → company_size. */
function attributeKey(name: string): string {
  const base = name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 40);
  return base || "field";
}

export async function createAttribute(
  botId: string,
  input: { name: string; type: string },
): Promise<BuilderAttribute> {
  const base = attributeKey(input.name);
  let key = base;

  // Keys stay stable across renames; make the generated one unique per bot.
  for (let attempt = 2; attempt < 50; attempt += 1) {
    const taken = await db.contactAttribute.findUnique({
      where: { botId_key: { botId, key } },
      select: { id: true },
    });
    if (!taken) break;
    key = `${base.slice(0, 36)}_${attempt}`;
  }

  return db.contactAttribute.create({
    data: { botId, name: input.name, key, type: input.type },
    select: ATTRIBUTE_SELECT,
  });
}

export async function updateAttribute(
  botId: string,
  attributeId: string,
  patch: { name?: string; type?: string },
): Promise<BuilderAttribute | null> {
  const existing = await db.contactAttribute.findFirst({
    where: { id: attributeId, botId },
    select: { id: true },
  });
  if (!existing) return null;

  return db.contactAttribute.update({
    where: { id: attributeId },
    data: {
      ...(patch.name !== undefined ? { name: patch.name } : {}),
      ...(patch.type !== undefined ? { type: patch.type } : {}),
    },
    select: ATTRIBUTE_SELECT,
  });
}

/** Workflows whose Ask steps or required fields save into this attribute. */
async function workflowsUsingAttribute(
  botId: string,
  attributeId: string,
): Promise<string[]> {
  const rows = await db.workflow.findMany({
    where: { botId },
    select: {
      name: true,
      requiredFields: true,
      steps: { select: { config: true } },
    },
  });

  const savesHere = (value: unknown) =>
    Boolean(value) &&
    typeof value === "object" &&
    (value as { type?: unknown }).type === "attribute" &&
    (value as { attributeId?: unknown }).attributeId === attributeId;

  return rows
    .filter((row) => {
      const fields = parseRequiredFields(row.requiredFields);
      if (fields.some((field) => savesHere(field.saveTo))) return true;
      return row.steps.some((step) => savesHere(asRecord(step.config).saveTo));
    })
    .map((row) => row.name);
}

export type DeleteAttributeResult =
  | { ok: true }
  | { ok: false; usedBy: string[] };

/**
 * Deletes an attribute, unless a flow still saves into it. The caller may pass
 * `force` to delete anyway (see `forceDeleteAttribute`).
 */
export async function deleteAttribute(
  botId: string,
  attributeId: string,
): Promise<DeleteAttributeResult> {
  const existing = await db.contactAttribute.findFirst({
    where: { id: attributeId, botId },
    select: { id: true },
  });
  if (!existing) return { ok: true };

  const usedBy = await workflowsUsingAttribute(botId, attributeId);
  if (usedBy.length > 0) return { ok: false, usedBy };

  await db.contactAttribute.delete({ where: { id: attributeId } });
  return { ok: true };
}

/** Deletes the attribute and strips its stored value from every contact. */
export async function forceDeleteAttribute(
  botId: string,
  attributeId: string,
): Promise<boolean> {
  const deleted = await db.contactAttribute.deleteMany({
    where: { id: attributeId, botId },
  });
  if (deleted.count === 0) return false;

  const contacts = await db.contact.findMany({
    where: { botId },
    select: { id: true, customFields: true },
  });

  for (const contact of contacts) {
    const fields = asRecord(contact.customFields);
    if (!(attributeId in fields)) continue;

    delete fields[attributeId];
    await db.contact.update({
      where: { id: contact.id },
      data: { customFields: fields as Prisma.InputJsonValue },
    });
  }

  return true;
}

