/**
 * Save validation for a flow: settings, AI trigger and graph structure.
 *
 * The builder and the API run this same function. The API additionally checks
 * that flow variable names are unique against the bot's other variables.
 */

import { graphIssues } from "@/lib/flows/graph";
import { nodeIssues } from "@/lib/flows/node-validation";
import {
  SYSTEM_VARIABLES,
  VARIABLE_NAME_PATTERN,
  normalizeVariableName,
} from "@/lib/flows/variables";
import type {
  FlowIssue,
  FlowSaveInput,
  FlowTriggerSettings,
  FlowValidationContext,
} from "@/lib/flows/types";

const PARAMETER_KEY_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
const SYSTEM_KEYS = new Set<string>(
  SYSTEM_VARIABLES.map((variable) => variable.key),
);

export function validateTrigger(
  trigger: FlowTriggerSettings,
  context: FlowValidationContext,
): FlowIssue[] {
  if (trigger.triggerType !== "ai") return [];

  const issues: FlowIssue[] = [];
  const add = (message: string) =>
    issues.push({ stepKey: null, scope: "trigger", message });

  const name = trigger.triggerName.trim();
  if (!name) add("Give this AI trigger a name.");
  if (!trigger.triggerDescription.trim()) {
    add("Describe when the AI should use this trigger.");
  }

  if (name) {
    const normalized = normalizeVariableName(name);
    const duplicate = context.peers.find(
      (peer) =>
        normalizeVariableName(peer.triggerName) === normalized &&
        peer.triggerName.trim(),
    );
    if (duplicate) {
      add(
        `The trigger name “${name}” is already used by “${duplicate.name}”. Choose another name.`,
      );
    }
  }

  if (context.peers.length + 1 > context.maxTriggers) {
    add(
      `This chatbot can have at most ${context.maxTriggers} AI triggers. Turn one off or delete a flow first.`,
    );
  }

  const seenKeys = new Set<string>();
  for (const parameter of trigger.triggerParameters) {
    const key = parameter.key.trim();
    if (!PARAMETER_KEY_PATTERN.test(key)) {
      add("A parameter has an invalid internal key. Remove and re-add it.");
    } else if (seenKeys.has(key)) {
      add("Two parameters share the same internal key. Remove one.");
    }
    seenKeys.add(key);

    if (!parameter.name.trim()) add("Every parameter needs a name.");
    if (!parameter.description.trim()) {
      add("Every parameter needs a description so the AI knows what to ask.");
    }

    const variable = parameter.variable.trim();
    if (!variable) {
      add(`Choose a variable for the “${parameter.name || key}” parameter.`);
    } else if (!VARIABLE_NAME_PATTERN.test(variable)) {
      add(
        `The variable “${variable}” is invalid. Use letters, digits and underscores.`,
      );
    } else if (SYSTEM_KEYS.has(variable)) {
      add(
        `System variables are read only, so “${parameter.name || variable}” cannot save to {${variable}}.`,
      );
    }
  }

  return issues;
}

export function validateFlowInput(
  input: FlowSaveInput,
  context: FlowValidationContext,
): FlowIssue[] {
  const issues: FlowIssue[] = [];

  if (!input.name.trim()) {
    issues.push({
      stepKey: null,
      scope: "flow",
      message: "Give this flow a name.",
    });
  }

  if (
    input.active &&
    input.triggerType === "conversation_start" &&
    context.conversationStartPeers.length > 0
  ) {
    const names = context.conversationStartPeers.map((flow) => flow.name);
    issues.push({
      stepKey: null,
      scope: "trigger",
      message:
        names.length === 1
          ? `“${names[0]}” already starts every conversation. Only one active flow can do that.`
          : `Only one active flow can start every conversation. Turn off ${names
              .map((name) => `“${name}”`)
              .join(", ")} first.`,
    });
  }

  issues.push(...validateTrigger(input, context));
  issues.push(...graphIssues(input.steps, input.entryKey, context.flows));
  issues.push(...nodeIssues(input.steps, context.flows));

  return issues;
}
