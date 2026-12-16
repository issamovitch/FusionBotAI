import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { flowTargetValue } from "@/lib/flows/types";
import {
  RESERVED_VARIABLE_KEYS,
  VARIABLE_NAME_PATTERN,
} from "@/lib/flows/variables";

/**
 * Flow JSON helpers.
 *
 * Node configs are plain JSON. Two conventions are used everywhere:
 * - a target/source variable is stored in a property named `variable`;
 * - text references it as `{variable}`.
 *
 * This keeps duplicate detection and "used by" warnings working across node
 * types that do not exist yet.
 */

function collectVariableNames(value: unknown, output: Set<string>): void {
  if (Array.isArray(value)) {
    for (const entry of value) collectVariableNames(entry, output);
    return;
  }
  if (!value || typeof value !== "object") return;

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "variable" && typeof entry === "string") {
      const name = entry.trim();
      if (VARIABLE_NAME_PATTERN.test(name)) output.add(name);
      continue;
    }
    collectVariableNames(entry, output);
  }
}

function usesVariable(value: unknown, variable: string): boolean {
  const token = `{${variable}}`;
  let found = false;

  function check(entry: unknown): void {
    if (found) return;
    if (typeof entry === "string") {
      if (entry.includes(token)) found = true;
      return;
    }
    if (Array.isArray(entry)) {
      for (const item of entry) check(item);
      return;
    }
    if (!entry || typeof entry !== "object") return;

    for (const [key, item] of Object.entries(entry as Record<string, unknown>)) {
      if (key === "variable" && item === variable) {
        found = true;
        return;
      }
      check(item);
    }
  }

  check(value);
  return found;
}

type FlowJsonRow = {
  name: string;
  triggerParameters: Prisma.JsonValue;
  steps: Array<{
    config: Prisma.JsonValue;
    branches: Prisma.JsonValue | null;
  }>;
};

async function loadFlowJson(
  botId: string,
  excludeFlowId?: string,
): Promise<FlowJsonRow[]> {
  return db.flow.findMany({
    where: {
      botId,
      ...(excludeFlowId ? { id: { not: excludeFlowId } } : {}),
    },
    select: {
      name: true,
      triggerParameters: true,
      steps: { select: { config: true, branches: true } },
    },
  });
}

/**
 * Every variable name declared by a flow: AI trigger parameters and any node
 * config property named `variable` (targets and branch sources).
 */
export async function listFlowVariableKeys(
  botId: string,
  excludeFlowId?: string,
): Promise<string[]> {
  const [flows, attributes, botVariables] = await Promise.all([
    loadFlowJson(botId, excludeFlowId),
    db.contactAttribute.findMany({
      where: { botId },
      select: { key: true },
    }),
    db.botVariable.findMany({
      where: { botId },
      select: { key: true },
    }),
  ]);
  const keys = new Set<string>();

  for (const flow of flows) {
    collectVariableNames(flow.triggerParameters, keys);
    for (const step of flow.steps) {
      collectVariableNames(step.config, keys);
      collectVariableNames(step.branches, keys);
    }
  }

  // Setting or reading an existing contact field, custom attribute or bot
  // variable is not the declaration of a flow variable with the same name.
  const baseKeys = new Set<string>([
    ...RESERVED_VARIABLE_KEYS,
    ...attributes.map((attribute) => attribute.key),
    ...botVariables.map((variable) => variable.key),
  ]);
  const normalizedBase = new Set(
    [...baseKeys].map((key) => key.toLowerCase()),
  );

  return [...keys].filter((key) => !normalizedBase.has(key.toLowerCase()));
}

/** Names of the flows that read or write one variable. */
export async function flowsUsingVariable(
  botId: string,
  variable: string,
): Promise<string[]> {
  const flows = await loadFlowJson(botId);
  const names = new Set<string>();

  for (const flow of flows) {
    let used = usesVariable(flow.triggerParameters, variable);
    if (!used) {
      for (const step of flow.steps) {
        if (
          usesVariable(step.config, variable) ||
          usesVariable(step.branches, variable)
        ) {
          used = true;
          break;
        }
      }
    }
    if (used) names.add(flow.name);
  }

  return [...names];
}

function referencesFlow(value: unknown, flowId: string): boolean {
  let found = false;
  const targetValue = flowTargetValue(flowId);

  function check(entry: unknown): void {
    if (found) return;
    if (typeof entry === "string") {
      if (entry === targetValue) found = true;
      return;
    }
    if (Array.isArray(entry)) {
      for (const item of entry) check(item);
      return;
    }
    if (!entry || typeof entry !== "object") return;

    for (const [key, item] of Object.entries(entry as Record<string, unknown>)) {
      if (
        (key === "flowId" ||
          key === "afterPaymentFlowId" ||
          key === "cancelledFlowId") &&
        item === flowId
      ) {
        found = true;
        return;
      }
      check(item);
    }
  }

  check(value);
  return found;
}

/**
 * Flows whose buttons or nodes still point at `flowId` (Run flow, button
 * actions). Used by the delete warning.
 */
export async function flowsDependingOn(
  botId: string,
  flowId: string,
): Promise<string[]> {
  const flows = await loadFlowJson(botId, flowId);
  const names = new Set<string>();

  for (const flow of flows) {
    let used = false;
    for (const step of flow.steps) {
      if (
        referencesFlow(step.config, flowId) ||
        referencesFlow(step.branches, flowId)
      ) {
        used = true;
        break;
      }
    }
    if (used) names.add(flow.name);
  }

  return [...names];
}
