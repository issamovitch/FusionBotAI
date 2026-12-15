/**
 * Client-safe scan of a flow's node configs for declared/used variable names.
 *
 * Any property named `variable` (set targets, AI outputs, API mappings, button
 * saves, condition operands, trigger parameters) names a variable. Used by the
 * builder so a variable mapped in one node appears in later node pickers
 * before the flow is even saved.
 */

import type { FlowStepSnapshot } from "@/lib/flows/types";

export function collectVariableKeys(
  value: unknown,
  output: Set<string> = new Set(),
): Set<string> {
  if (Array.isArray(value)) {
    for (const entry of value) collectVariableKeys(entry, output);
    return output;
  }
  if (!value || typeof value !== "object") return output;

  for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
    if (key === "variable" && typeof entry === "string") {
      const name = entry.trim();
      if (name) output.add(name);
      continue;
    }
    collectVariableKeys(entry, output);
  }

  return output;
}

export function declaredStepVariableKeys(
  steps: FlowStepSnapshot[],
): string[] {
  const keys = new Set<string>();
  for (const step of steps) {
    collectVariableKeys(step.config, keys);
    collectVariableKeys(step.branches, keys);
  }
  return [...keys];
}

export type TargetVariable = {
  key: string;
  stepKey: string;
};

function pushTarget(
  output: TargetVariable[],
  step: FlowStepSnapshot,
  key: unknown,
): void {
  if (typeof key !== "string") return;
  const value = key.trim();
  if (value) output.push({ key: value, stepKey: step.key });
}

/**
 * Variables a node writes to. Used by Save to enforce the bot-wide unique
 * variable names (reads such as Condition operands are deliberately excluded).
 */
export function declaredTargetVariables(
  steps: FlowStepSnapshot[],
): TargetVariable[] {
  const output: TargetVariable[] = [];

  for (const step of steps) {
    const config = step.config as Record<string, unknown>;

    if (step.type === "set_variable") {
      pushTarget(output, step, config.variable);
    } else if (step.type === "ai") {
      pushTarget(output, step, config.variable);
      if (Array.isArray(config.fields)) {
        for (const field of config.fields) {
          if (field && typeof field === "object") {
            pushTarget(
              output,
              step,
              (field as Record<string, unknown>).variable,
            );
          }
        }
      }
    } else if (step.type === "api_request") {
      pushTarget(output, step, config.responseVariable);
      if (Array.isArray(config.mappings)) {
        for (const mapping of config.mappings) {
          if (mapping && typeof mapping === "object") {
            pushTarget(
              output,
              step,
              (mapping as Record<string, unknown>).variable,
            );
          }
        }
      }
    } else if (step.type === "update_contact") {
      if (Array.isArray(config.values)) {
        for (const entry of config.values) {
          if (entry && typeof entry === "object") {
            pushTarget(output, step, (entry as Record<string, unknown>).field);
          }
        }
      }
    }

    const buttonLists: unknown[] = [];
    if (Array.isArray(config.buttons)) buttonLists.push(config.buttons);
    if (Array.isArray(config.replies)) buttonLists.push(config.replies);
    if (Array.isArray(config.cards)) {
      for (const card of config.cards) {
        if (card && typeof card === "object") {
          buttonLists.push((card as Record<string, unknown>).buttons);
        }
      }
    }
    for (const list of buttonLists) {
      if (!Array.isArray(list)) continue;
      for (const button of list) {
        if (!button || typeof button !== "object") continue;
        const save = (button as Record<string, unknown>).save;
        if (save && typeof save === "object" && (save as Record<string, unknown>).target === "variable") {
          pushTarget(output, step, (save as Record<string, unknown>).variable);
        }
      }
    }
  }

  return output;
}

