import "server-only";

import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";
import { VARIABLE_NAME_PATTERN } from "@/lib/flows/variables";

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

async function loadFlowJson(botId: string): Promise<FlowJsonRow[]> {
  return db.flow.findMany({
    where: { botId },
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
export async function listFlowVariableKeys(botId: string): Promise<string[]> {
  const flows = await loadFlowJson(botId);
  const keys = new Set<string>();

  for (const flow of flows) {
    collectVariableNames(flow.triggerParameters, keys);
    for (const step of flow.steps) {
      collectVariableNames(step.config, keys);
      collectVariableNames(step.branches, keys);
    }
  }

  return [...keys];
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
