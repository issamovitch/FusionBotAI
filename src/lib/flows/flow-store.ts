import "server-only";

import { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { maxTriggersPerBot } from "@/lib/flows/config";
import { validateFlowInput } from "@/lib/flows/flow-validation";
import { flowWarnings } from "@/lib/flows/flow-warnings";
import { flowsDependingOn, listFlowVariableKeys } from "@/lib/flows/references";
import { declaredTargetVariables } from "@/lib/flows/step-variables";
import type { SaveFlowDraftPayload } from "@/lib/flows/schemas";
import {
  CONDITION_OPERATORS,
  FLOW_PARAMETER_TYPES,
  FLOW_STEP_TYPES,
  type ConditionOperator,
  type ConditionRule,
  type FlowDetail,
  type FlowDetailContext,
  type FlowIssue,
  type FlowParameterType,
  type FlowStepBranches,
  type FlowStepSnapshot,
  type FlowStepType,
  type FlowSummary,
  type FlowTriggerParameter,
  type FlowTriggerPeer,
} from "@/lib/flows/types";
import {
  normalizeVariableName,
  reservedVariableDefinitions,
} from "@/lib/flows/variables";

const DRAFT_SELECT = {
  flowId: true,
  name: true,
  triggerType: true,
  triggerName: true,
  triggerDescription: true,
  triggerParameters: true,
  entryKey: true,
  startX: true,
  startY: true,
  steps: true,
  updatedAt: true,
} as const;

const FLOW_SELECT = {
  id: true,
  botId: true,
  name: true,
  active: true,
  triggerType: true,
  triggerName: true,
  triggerDescription: true,
  triggerParameters: true,
  entryKey: true,
  startX: true,
  startY: true,
  updatedAt: true,
  draft: { select: DRAFT_SELECT },
} as const;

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

type FlowRecord = Prisma.FlowGetPayload<{ select: typeof FLOW_SELECT }>;
type StepRecord = Prisma.FlowStepGetPayload<{ select: typeof STEP_SELECT }>;
type DraftRecord = NonNullable<FlowRecord["draft"]>;

const FLOW_WITH_STEPS_SELECT = {
  ...FLOW_SELECT,
  steps: {
    orderBy: [{ position: "asc" as const }, { createdAt: "asc" as const }],
    select: STEP_SELECT,
  },
} satisfies Prisma.FlowSelect;

type FlowWithSteps = Prisma.FlowGetPayload<{
  select: typeof FLOW_WITH_STEPS_SELECT;
}>;

type FlowSnapshot = {
  name: string;
  triggerType: FlowRecord["triggerType"];
  triggerName: string;
  triggerDescription: string;
  triggerParameters: FlowTriggerParameter[];
  entryKey: string | null;
  startX: number | null;
  startY: number | null;
  steps: FlowStepSnapshot[];
};

type NormalizedFlowSnapshot = FlowSnapshot & {
  startX: number;
  startY: number;
};

export type FlowContext = FlowDetailContext;

export type FlowWriteError = {
  ok: false;
  status: 400 | 404 | 409;
  error: string;
  issues?: FlowIssue[];
  usedBy?: string[];
};

export type FlowWriteResult =
  | { ok: true; context: FlowContext; warnings: FlowIssue[] }
  | FlowWriteError;

export type FlowDeleteResult = { ok: true } | FlowWriteError;

function asRecord(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseParameterType(value: unknown): FlowParameterType {
  return FLOW_PARAMETER_TYPES.find((type) => type === value) ?? "text";
}

function parseStepType(value: string): FlowStepType {
  return FLOW_STEP_TYPES.find((type) => type === value) ?? "text";
}

function asTriggerParameters(value: Prisma.JsonValue | null): FlowTriggerParameter[] {
  if (!Array.isArray(value)) return [];

  return value.flatMap((entry) => {
    const item = asRecord(entry as Prisma.JsonValue);
    const key = asString(item.key);
    const variable = asString(item.variable);
    if (!key || !variable) return [];
    return [
      {
        key,
        name: asString(item.name),
        description: asString(item.description),
        type: parseParameterType(item.type),
        variable,
      },
    ];
  });
}

function asBranches(value: Prisma.JsonValue | null): FlowStepBranches | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;
  return {
    else: asString(source.else) || null,
    success: asString(source.success) || null,
    error: asString(source.error) || null,
    ...(Array.isArray(source.rules)
      ? { rules: parseConditionRules(source.rules) }
      : {}),
  };
}

function parseConditionRules(value: unknown[]): ConditionRule[] {
  return value.flatMap((entry) => {
    const item = asRecord(entry as Prisma.JsonValue);
    const id = asString(item.id);
    if (!id) return [];
    const operator = CONDITION_OPERATORS.find(
      (candidate) => candidate === item.operator,
    ) as ConditionOperator | undefined;
    return [
      {
        id,
        variable: asString(item.variable),
        operator: operator ?? "equals",
        ...(typeof item.value === "string" ? { value: item.value } : {}),
        ...(typeof item.otherVariable === "string" &&
        item.otherVariable.trim()
          ? { otherVariable: item.otherVariable.trim() }
          : {}),
        next: asString(item.next),
      },
    ];
  });
}

function toStep(row: StepRecord): FlowStepSnapshot {
  return {
    key: row.key,
    type: parseStepType(row.type),
    position: row.position,
    x: row.x,
    y: row.y,
    config: asRecord(row.config),
    nextKey: row.nextKey,
    branches: asBranches(row.branches),
  };
}

function parseDraftSteps(value: Prisma.JsonValue): FlowStepSnapshot[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry, index) => {
    const item = asRecord(entry as Prisma.JsonValue);
    const key = asString(item.key);
    if (!key) return [];
    return [
      {
        key,
        type: parseStepType(asString(item.type)),
        position:
          typeof item.position === "number" ? item.position : index,
        x: typeof item.x === "number" ? item.x : 0,
        y: typeof item.y === "number" ? item.y : 0,
        config: asRecord(item.config as Prisma.JsonValue),
        nextKey: typeof item.nextKey === "string" ? item.nextKey : null,
        branches: asBranches(
          (item.branches ?? null) as Prisma.JsonValue | null,
        ),
      },
    ];
  });
}

function liveSnapshot(flow: FlowWithSteps): FlowSnapshot {
  return {
    name: flow.name,
    triggerType: flow.triggerType,
    triggerName: flow.triggerName,
    triggerDescription: flow.triggerDescription,
    triggerParameters: asTriggerParameters(flow.triggerParameters),
    entryKey: flow.entryKey,
    startX: flow.startX,
    startY: flow.startY,
    steps: flow.steps.map(toStep),
  };
}

function draftSnapshot(draft: DraftRecord): FlowSnapshot {
  return {
    name: draft.name,
    triggerType: draft.triggerType,
    triggerName: draft.triggerName,
    triggerDescription: draft.triggerDescription,
    triggerParameters: asTriggerParameters(draft.triggerParameters),
    entryKey: draft.entryKey,
    startX: draft.startX,
    startY: draft.startY,
    steps: parseDraftSteps(draft.steps),
  };
}

function normalizeSnapshot(
  snapshot: FlowSnapshot,
): NormalizedFlowSnapshot {
  const isAi = snapshot.triggerType === "ai";
  const entryKey = snapshot.steps.length === 0 ? null : snapshot.entryKey;
  const entry =
    entryKey !== null
      ? snapshot.steps.find((step) => step.key === entryKey) ?? null
      : null;
  return {
    ...snapshot,
    name: snapshot.name.trim(),
    triggerName: isAi ? snapshot.triggerName.trim() : "",
    triggerDescription: isAi ? snapshot.triggerDescription.trim() : "",
    triggerParameters: isAi
      ? snapshot.triggerParameters.map((parameter) => ({
          key: parameter.key.trim(),
          name: parameter.name.trim(),
          description: parameter.description.trim(),
          type: parameter.type,
          variable: parameter.variable.trim(),
        }))
      : [],
    entryKey,
    startX: Math.round(snapshot.startX ?? (entry ? entry.x - 320 : 120)),
    startY: Math.round(snapshot.startY ?? (entry ? entry.y : 60)),
    steps: snapshot.steps.map((step, index) => ({
      ...step,
      position: index,
    })),
  };
}

function snapshotSignature(snapshot: NormalizedFlowSnapshot): string {
  return JSON.stringify({
    name: snapshot.name.trim(),
    triggerType: snapshot.triggerType,
    triggerName: snapshot.triggerType === "ai" ? snapshot.triggerName.trim() : "",
    triggerDescription:
      snapshot.triggerType === "ai" ? snapshot.triggerDescription.trim() : "",
    triggerParameters:
      snapshot.triggerType === "ai"
        ? snapshot.triggerParameters.map((parameter) => [
            parameter.key.trim(),
            parameter.name.trim(),
            parameter.description.trim(),
            parameter.type,
            parameter.variable.trim(),
          ])
        : [],
    entryKey: snapshot.steps.length === 0 ? null : snapshot.entryKey,
    startX: snapshot.startX,
    startY: snapshot.startY,
    steps: snapshot.steps.map((step) => [
      step.key,
      step.type,
      step.nextKey,
      step.branches ?? null,
      step.config,
      Math.round(step.x),
      Math.round(step.y),
    ]),
  });
}

function snapshotFromPayload(
  payload: SaveFlowDraftPayload,
): NormalizedFlowSnapshot {
  return normalizeSnapshot({
    name: payload.name,
    triggerType: payload.triggerType,
    triggerName: payload.triggerName,
    triggerDescription: payload.triggerDescription,
    triggerParameters: payload.triggerParameters.map((parameter) => ({
      key: parameter.key.trim(),
      name: parameter.name.trim(),
      description: parameter.description.trim(),
      type: parameter.type,
      variable: parameter.variable.trim(),
    })),
    entryKey: payload.entryKey,
    startX: payload.startX ?? null,
    startY: payload.startY ?? null,
    steps: payload.steps.map((step, index) => ({
      key: step.key,
      type: step.type,
      position: index,
      x: step.x,
      y: step.y,
      config: step.config,
      nextKey: step.nextKey ?? null,
      branches: step.branches ?? null,
    })),
  });
}

function detailFromSnapshot(
  flow: FlowRecord,
  snapshot: NormalizedFlowSnapshot,
  updatedAt: Date,
): FlowDetail {
  return {
    id: flow.id,
    botId: flow.botId,
    name: snapshot.name,
    active: flow.active,
    triggerType: snapshot.triggerType,
    triggerName: snapshot.triggerName,
    triggerDescription: snapshot.triggerDescription,
    triggerParameters: snapshot.triggerParameters,
    entryKey: snapshot.entryKey,
    startX: snapshot.startX,
    startY: snapshot.startY,
    steps: snapshot.steps,
    updatedAt: updatedAt.toISOString(),
  };
}

async function loadSteps(flowId: string): Promise<FlowStepSnapshot[]> {
  const rows = await db.flowStep.findMany({
    where: { flowId },
    orderBy: [{ position: "asc" }, { createdAt: "asc" }],
    select: STEP_SELECT,
  });
  return rows.map(toStep);
}

async function aiPeers(
  botId: string,
  excludeFlowId?: string,
): Promise<FlowTriggerPeer[]> {
  return db.flow.findMany({
    where: {
      botId,
      triggerType: "ai",
      ...(excludeFlowId ? { id: { not: excludeFlowId } } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, triggerName: true },
  });
}

async function conversationStartPeers(
  botId: string,
  excludeFlowId?: string,
): Promise<Array<{ id: string; name: string }>> {
  return db.flow.findMany({
    where: {
      botId,
      triggerType: "conversation_start",
      active: true,
      ...(excludeFlowId ? { id: { not: excludeFlowId } } : {}),
    },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  });
}

async function flowOptions(botId: string): Promise<Array<{ id: string; name: string; active: boolean }>> {
  return db.flow.findMany({
    where: { botId },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true, active: true },
  });
}

async function contextFor(flow: FlowRecord): Promise<FlowContext> {
  const [liveSteps, peers, starts, flows] = await Promise.all([
    flow.draft ? Promise.resolve([]) : loadSteps(flow.id),
    aiPeers(flow.botId, flow.id),
    conversationStartPeers(flow.botId, flow.id),
    flowOptions(flow.botId),
  ]);

  const snapshot = normalizeSnapshot(
    flow.draft
      ? draftSnapshot(flow.draft)
      : {
          name: flow.name,
          triggerType: flow.triggerType,
          triggerName: flow.triggerName,
          triggerDescription: flow.triggerDescription,
          triggerParameters: asTriggerParameters(flow.triggerParameters),
          entryKey: flow.entryKey,
          startX: flow.startX,
          startY: flow.startY,
          steps: liveSteps,
        },
  );

  return {
    flow: detailFromSnapshot(
      flow,
      snapshot,
      flow.draft?.updatedAt ?? flow.updatedAt,
    ),
    peers,
    conversationStartPeers: starts,
    flows,
    maxTriggers: maxTriggersPerBot(),
    hasUnpublishedChanges: Boolean(flow.draft),
    draftSavedAt: flow.draft?.updatedAt.toISOString() ?? null,
  };
}

export async function listFlows(botId: string): Promise<FlowSummary[]> {
  const rows = await db.flow.findMany({
    where: { botId },
    orderBy: { updatedAt: "desc" },
    select: {
      id: true,
      name: true,
      active: true,
      triggerType: true,
      triggerName: true,
      triggerDescription: true,
      updatedAt: true,
      draft: { select: { updatedAt: true } },
      _count: { select: { steps: true } },
    },
  });

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    active: row.active,
    triggerType: row.triggerType,
    triggerName: row.triggerName,
    triggerDescription: row.triggerDescription,
    stepCount: row._count.steps,
    updatedAt: row.updatedAt.toISOString(),
    hasDraft: Boolean(row.draft),
  }));
}

export async function getFlowContext(
  botId: string,
  flowId: string,
): Promise<FlowContext | null> {
  const row = await db.flow.findFirst({
    where: { id: flowId, botId },
    select: FLOW_SELECT,
  });
  return row ? contextFor(row) : null;
}

export async function createFlow(
  botId: string,
  name: string,
): Promise<FlowContext> {
  const flow = await db.flow.create({
    data: {
      botId,
      name: name.trim() || "New flow",
      active: true,
      triggerType: "none",
    },
    select: FLOW_SELECT,
  });
  return contextFor(flow);
}

type NameDefinition = { key: string; name: string; kind: string };

/**
 * A parameter variable that is not a contact field, custom attribute or bot
 * variable is a run-local flow variable. Its name must still be unique across
 * the bot, including other flows' flow variables.
 */
async function variableIssues(
  botId: string,
  flowId: string,
  parameters: FlowTriggerParameter[],
): Promise<FlowIssue[]> {
  const [attributes, botVariables, otherFlowVariables] = await Promise.all([
    db.contactAttribute.findMany({
      where: { botId },
      select: { key: true, name: true },
    }),
    db.botVariable.findMany({
      where: { botId },
      select: { key: true, name: true },
    }),
    listFlowVariableKeys(botId, flowId),
  ]);

  const reserved = reservedVariableDefinitions();
  const systemKeys = new Set(
    reserved
      .filter((definition) => definition.kind === "system variable")
      .map((definition) => definition.key),
  );

  const definitions: NameDefinition[] = [
    ...reserved,
    ...attributes.map((attribute) => ({
      ...attribute,
      kind: "custom attribute",
    })),
    ...botVariables.map((variable) => ({
      ...variable,
      kind: "bot variable",
    })),
    ...otherFlowVariables.map((key) => ({
      key,
      name: key,
      kind: "flow variable",
    })),
  ];

  const targetKeys = new Set<string>([
    ...reserved
      .filter((definition) => definition.kind === "contact field")
      .map((definition) => definition.key),
    ...attributes.map((attribute) => attribute.key),
    ...botVariables.map((variable) => variable.key),
  ]);

  const issues: FlowIssue[] = [];
  const declaredFlowVariables = new Map<string, string>();

  for (const parameter of parameters) {
    const variable = parameter.variable.trim();
    if (!variable) continue;

    // Contact fields, custom attributes and bot variables are existing targets.
    if (targetKeys.has(variable)) continue;
    if (systemKeys.has(variable)) continue; // reported by the trigger validator

    const normalized = normalizeVariableName(variable);
    const earlier = declaredFlowVariables.get(normalized);
    if (earlier && earlier !== variable) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: `“${variable}” and “${earlier}” differ only by case and cannot both be variables. Choose another name.`,
      });
      continue;
    }

    const conflict = definitions.find(
      (definition) =>
        normalizeVariableName(definition.key) === normalized ||
        normalizeVariableName(definition.name) === normalized,
    );

    if (conflict) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: `“${variable}” conflicts with ${conflict.kind} “${conflict.name}” ({${conflict.key}}). Choose another name.`,
      });
      continue;
    }

    declaredFlowVariables.set(normalized, variable);
  }

  return issues;
}

/**
 * Enforces the bot-wide unique variable names for every variable a node writes
 * to (Set variable, AI outputs, API mappings, Update contact, button saves).
 */
async function nodeVariableIssues(
  botId: string,
  flowId: string,
  steps: FlowStepSnapshot[],
): Promise<FlowIssue[]> {
  const targets = declaredTargetVariables(steps);
  if (targets.length === 0) return [];

  const [attributes, botVariables, otherFlowVariables] = await Promise.all([
    db.contactAttribute.findMany({
      where: { botId },
      select: { key: true, name: true },
    }),
    db.botVariable.findMany({
      where: { botId },
      select: { key: true, name: true },
    }),
    listFlowVariableKeys(botId, flowId),
  ]);

  const reserved = reservedVariableDefinitions();
  const systemKeys = new Set(
    reserved
      .filter((definition) => definition.kind === "system variable")
      .map((definition) => definition.key),
  );
  const existingTargets = new Set<string>([
    ...reserved
      .filter((definition) => definition.kind === "contact field")
      .map((definition) => definition.key),
    ...attributes.map((attribute) => attribute.key),
    ...botVariables.map((variable) => variable.key),
  ]);
  const definitions: NameDefinition[] = [
    ...reserved,
    ...attributes.map((attribute) => ({
      ...attribute,
      kind: "custom attribute",
    })),
    ...botVariables.map((variable) => ({
      ...variable,
      kind: "bot variable",
    })),
    ...otherFlowVariables.map((key) => ({
      key,
      name: key,
      kind: "flow variable",
    })),
  ];

  const issues: FlowIssue[] = [];
  const declared = new Map<string, string>();

  for (const target of targets) {
    if (existingTargets.has(target.key) || systemKeys.has(target.key)) continue;

    const normalized = normalizeVariableName(target.key);
    const earlier = declared.get(normalized);
    if (earlier && earlier !== target.key) {
      issues.push({
        stepKey: target.stepKey,
        message: `“${target.key}” and “${earlier}” differ only by case and cannot both be flow variables. Choose another name.`,
      });
      continue;
    }

    const conflict = definitions.find(
      (definition) =>
        normalizeVariableName(definition.key) === normalized ||
        normalizeVariableName(definition.name) === normalized,
    );
    if (conflict) {
      issues.push({
        stepKey: target.stepKey,
        message: `“${target.key}” conflicts with ${conflict.kind} “${conflict.name}” ({${conflict.key}}). Choose another name.`,
      });
      continue;
    }

    declared.set(normalized, target.key);
  }

  return issues;
}

async function findFlowWithSteps(
  botId: string,
  flowId: string,
): Promise<FlowWithSteps | null> {
  return db.flow.findFirst({
    where: { id: flowId, botId },
    select: FLOW_WITH_STEPS_SELECT,
  });
}

export type DraftSaveResult =
  | {
      ok: true;
      hasUnpublishedChanges: boolean;
      draftSavedAt: string | null;
    }
  | FlowWriteError;

/** Autosaves the builder's working copy. Live rows are never touched. */
export async function saveDraft(
  botId: string,
  flowId: string,
  payload: SaveFlowDraftPayload,
): Promise<DraftSaveResult> {
  const existing = await findFlowWithSteps(botId, flowId);
  if (!existing) return { ok: false, status: 404, error: "Flow not found." };

  const snapshot = snapshotFromPayload(payload);
  const live = normalizeSnapshot(liveSnapshot(existing));

  // A draft that matches live is not an unpublished change: remove the row so
  // the list mark and "Unpublished changes" label clear themselves.
  if (snapshotSignature(snapshot) === snapshotSignature(live)) {
    await db.flowDraft.deleteMany({ where: { flowId } });
    return { ok: true, hasUnpublishedChanges: false, draftSavedAt: null };
  }

  const data = {
    name: snapshot.name,
    triggerType: snapshot.triggerType,
    triggerName: snapshot.triggerName,
    triggerDescription: snapshot.triggerDescription,
    triggerParameters:
      snapshot.triggerParameters as unknown as Prisma.InputJsonValue,
    entryKey: snapshot.entryKey,
    startX: snapshot.startX,
    startY: snapshot.startY,
    steps: snapshot.steps as unknown as Prisma.InputJsonValue,
  };

  const draft = await db.flowDraft.upsert({
    where: { flowId },
    create: { flowId, ...data },
    update: data,
    select: { updatedAt: true },
  });

  return {
    ok: true,
    hasUnpublishedChanges: true,
    draftSavedAt: draft.updatedAt.toISOString(),
  };
}

/** Validates the draft and copies it over the live flow (active is unchanged). */
export async function publishFlow(
  botId: string,
  flowId: string,
): Promise<FlowWriteResult> {
  const existing = await findFlowWithSteps(botId, flowId);
  if (!existing) return { ok: false, status: 404, error: "Flow not found." };

  const snapshot = normalizeSnapshot(
    existing.draft ? draftSnapshot(existing.draft) : liveSnapshot(existing),
  );
  const isAi = snapshot.triggerType === "ai";

  const peers = await aiPeers(botId, flowId);
  const [starts, flows] = await Promise.all([
    conversationStartPeers(botId, flowId),
    flowOptions(botId),
  ]);
  const issues = validateFlowInput(
    {
      ...snapshot,
      active: existing.active,
    },
    {
      peers,
      conversationStartPeers: starts,
      flows,
      maxTriggers: maxTriggersPerBot(),
    },
  );

  if (isAi && snapshot.triggerParameters.length > 0) {
    issues.push(...(await variableIssues(botId, flowId, snapshot.triggerParameters)));
  }
  if (snapshot.steps.length > 0) {
    issues.push(...(await nodeVariableIssues(botId, flowId, snapshot.steps)));
  }

  if (issues.length > 0) {
    return {
      ok: false,
      status: 400,
      error: "Fix these before publishing.",
      issues,
    };
  }

  await db.$transaction(async (tx) => {
    await tx.flowStep.deleteMany({ where: { flowId } });

    if (snapshot.steps.length > 0) {
      await tx.flowStep.createMany({
        data: snapshot.steps.map((step) => ({
          flowId,
          key: step.key,
          type: step.type,
          position: step.position,
          x: step.x,
          y: step.y,
          config: step.config as Prisma.InputJsonValue,
          nextKey: step.nextKey,
          branches:
            step.branches === null
              ? Prisma.DbNull
              : (step.branches as Prisma.InputJsonValue),
        })),
      });
    }

    // Active is deliberately not written here: the live switch stays as-is.
    await tx.flow.update({
      where: { id: flowId },
      data: {
        name: snapshot.name,
        triggerType: snapshot.triggerType,
        triggerName: snapshot.triggerName,
        triggerDescription: snapshot.triggerDescription,
        triggerParameters:
          snapshot.triggerParameters as unknown as Prisma.InputJsonValue,
        entryKey: snapshot.entryKey,
        startX: snapshot.startX,
        startY: snapshot.startY,
      },
    });
    await tx.flowDraft.deleteMany({ where: { flowId } });
  });

  const row = await db.flow.findFirst({
    where: { id: flowId, botId },
    select: FLOW_SELECT,
  });
  if (!row) return { ok: false, status: 404, error: "Flow not found." };

  const warningFlows = flows.map((flow) =>
    flow.id === flowId ? { ...flow, active: existing.active } : flow,
  );

  return {
    ok: true,
    context: await contextFor(row),
    warnings: flowWarnings(snapshot.steps, warningFlows),
  };
}

/** Deletes the draft so the builder resets to the live version. */
export async function discardDraft(
  botId: string,
  flowId: string,
): Promise<FlowContext | null> {
  const existing = await db.flow.findFirst({
    where: { id: flowId, botId },
    select: { id: true },
  });
  if (!existing) return null;

  await db.flowDraft.deleteMany({ where: { flowId } });
  const row = await db.flow.findFirst({
    where: { id: flowId, botId },
    select: FLOW_SELECT,
  });
  return row ? contextFor(row) : null;
}

export type FlowActiveResult =
  | { ok: true; active: boolean }
  | FlowWriteError;

/** Active is live-only and applies immediately, never waiting for Publish. */
export async function setFlowActive(
  botId: string,
  flowId: string,
  active: boolean,
): Promise<FlowActiveResult> {
  const existing = await db.flow.findFirst({
    where: { id: flowId, botId },
    select: { id: true, triggerType: true },
  });
  if (!existing) return { ok: false, status: 404, error: "Flow not found." };

  if (active && existing.triggerType === "conversation_start") {
    const peers = await conversationStartPeers(botId, flowId);
    if (peers.length > 0) {
      const names = peers.map((flow) => flow.name);
      const message =
        names.length === 1
          ? `“${names[0]}” already starts every conversation. Only one active flow can do that.`
          : `Only one active flow can start every conversation. Turn off ${names
              .map((name) => `“${name}”`)
              .join(", ")} first.`;
      return {
        ok: false,
        status: 400,
        error: message,
        issues: [{ stepKey: null, scope: "trigger", message }],
      };
    }
  }

  await db.flow.update({ where: { id: flowId }, data: { active } });
  return { ok: true, active };
}

export async function deleteFlow(
  botId: string,
  flowId: string,
  force = false,
): Promise<FlowDeleteResult> {
  const existing = await db.flow.findFirst({
    where: { id: flowId, botId },
    select: { id: true },
  });
  if (!existing) {
    return { ok: false, status: 404, error: "Flow not found." };
  }

  const usedBy = await flowsDependingOn(botId, flowId);
  if (usedBy.length > 0 && !force) {
    return {
      ok: false,
      status: 409,
      error: "This flow is used by another flow or button.",
      usedBy,
    };
  }

  await db.flow.delete({ where: { id: flowId } });
  return { ok: true };
}
