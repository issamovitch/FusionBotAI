/**
 * Graph validation and helpers shared by the builder and the save API.
 *
 * The flow is a chain from the Start node: `entryKey` is its first node, and
 * every node points to the next through `nextKey` or its extra branches.
 * Saving blocks loops, dead ends, unreachable nodes and missing entry.
 */

import { FLOW_NODE_META } from "@/lib/flows/nodes";
import {
  readCardConfig,
  readCarouselConfig,
  readEmbedConfig,
  readLinkConfig,
  readListConfig,
  readMediaConfig,
  readTypingDelayConfig,
} from "@/lib/flows/content-config";
import { isMediaNodeType } from "@/lib/flows/media";
import {
  readHandoffConfig,
  readSendEmailConfig,
  readStripeCheckoutConfig,
  readUpdateContactConfig,
} from "@/lib/flows/action-config";
import { resolveCheckoutTarget } from "@/lib/flows/checkout-targets";
import {
  readAiNodeConfig,
  readApiRequestConfig,
  readSetVariableConfig,
} from "@/lib/flows/logic-config";
import {
  readButtonsConfig,
  readQuickRepliesConfig,
  readTextConfig,
} from "@/lib/flows/node-config";
import { flowTargetId } from "@/lib/flows/types";
import type {
  FlowIssue,
  FlowOption,
  FlowStepSnapshot,
  FlowStepType,
} from "@/lib/flows/types";

/** Outputs a node has before any node-specific settings are added. */
export function stepOutputs(step: FlowStepSnapshot): string[] {
  if (step.type === "condition") {
    const rules = step.branches?.rules ?? [];
    return [...rules.map((rule) => `rule:${rule.id}`), "else"];
  }
  if (step.type === "api_request") return ["success", "error"];
  if (step.type === "ai") return ["success", "error"];
  if (step.type === "stripe_checkout") {
    return ["next", "success", "cancelled"];
  }
  if (step.type === "handoff") return [];
  return ["next"];
}

export function outputLabel(step: FlowStepSnapshot, output: string): string {
  if (output === "next") return "next";
  if (output === "else") return "else";
  if (output.startsWith("rule:")) {
    const id = output.slice("rule:".length);
    const index = (step.branches?.rules ?? []).findIndex(
      (rule) => rule.id === id,
    );
    return index >= 0 ? `Rule ${index + 1}` : "Rule";
  }
  const meta = FLOW_NODE_META[step.type];
  return meta.outputs.find((entry) => entry.id === output)?.label ?? output;
}

export function outputTarget(
  step: FlowStepSnapshot,
  output: string,
): string | null {
  if (output === "next") return step.nextKey;
  if (
    step.type === "stripe_checkout" &&
    (output === "success" || output === "cancelled")
  ) {
    const config = readStripeCheckoutConfig(step.config);
    const target =
      output === "success"
        ? config.afterPaymentFlowId
        : config.cancelledFlowId;
    return target.trim() || null;
  }
  if (output === "else" || output === "success" || output === "error") {
    return step.branches?.[output] ?? null;
  }
  if (output.startsWith("rule:")) {
    const id = output.slice("rule:".length);
    return (
      step.branches?.rules?.find((rule) => rule.id === id)?.next || null
    );
  }
  return null;
}

export type ResolvedOutputTarget =
  | { kind: "node"; key: string }
  | { kind: "flow"; flowId: string }
  | { kind: "missing" };

/**
 * Resolves an output to a node in this flow, another flow, or missing.
 * Stripe checkout success/cancelled outputs may store a node key, a `flow:`
 * target, or (older rows) a raw flow id.
 */
export function resolveOutputTarget(
  step: FlowStepSnapshot,
  output: string,
  stepKeys: ReadonlySet<string>,
  flows: ReadonlyArray<{ id: string }>,
): ResolvedOutputTarget | null {
  const target = outputTarget(step, output);
  if (!target) return null;

  if (
    step.type === "stripe_checkout" &&
    (output === "success" || output === "cancelled")
  ) {
    const raw = target.trim();
    const prefixedFlowId = flowTargetId(raw);
    if (prefixedFlowId) return { kind: "flow", flowId: prefixedFlowId };

    const resolved = resolveCheckoutTarget({
      value: raw,
      currentFlowId: "",
      nodeKey: step.key,
      stepKeys,
      flows,
    });
    if (!resolved.ok || !resolved.target) return { kind: "missing" };
    if (resolved.target.kind === "flow") {
      return { kind: "flow", flowId: resolved.target.flowId };
    }
    return { kind: "node", key: resolved.target.nodeKey };
  }

  const targetFlowId = flowTargetId(target);
  if (targetFlowId) return { kind: "flow", flowId: targetFlowId };
  return stepKeys.has(target)
    ? { kind: "node", key: target }
    : { kind: "missing" };
}

export function stepTargets(step: FlowStepSnapshot): string[] {
  return stepOutputs(step)
    .map((output) => outputTarget(step, output))
    .filter((target): target is string => Boolean(target));
}

export function allStepTargets(step: FlowStepSnapshot): string[] {
  return [
    step.nextKey,
    step.branches?.else,
    step.branches?.success,
    step.branches?.error,
    ...(step.branches?.rules ?? []).map((rule) => rule.next || null),
  ].filter((target): target is string => Boolean(target));
}

export function issuesByStep(issues: FlowIssue[]): {
  byStep: Map<string, string[]>;
  start: string[];
  general: string[];
} {
  const byStep = new Map<string, string[]>();
  const start: string[] = [];
  const general: string[] = [];

  for (const issue of issues) {
    if (issue.stepKey) {
      const list = byStep.get(issue.stepKey) ?? [];
      list.push(issue.message);
      byStep.set(issue.stepKey, list);
    } else if (issue.scope === "trigger" || issue.scope === "entry") {
      start.push(issue.message);
    } else {
      general.push(issue.message);
    }
  }

  return { byStep, start, general };
}

/** Topological columns from the entry, leaving unreachable nodes visible. */
export function autoLayout(
  steps: FlowStepSnapshot[],
  entryKey: string | null,
): Record<string, { x: number; y: number }> {
  const COLUMN = 320;
  const ROW = 170;
  const positions: Record<string, { x: number; y: number }> = {};
  if (steps.length === 0) return positions;

  const byKey = new Map(steps.map((step) => [step.key, step]));
  const depth = new Map<string, number>();
  const queue: string[] = entryKey && byKey.has(entryKey) ? [entryKey] : [];
  if (queue.length > 0) depth.set(queue[0], 0);

  while (queue.length > 0) {
    const key = queue.shift() as string;
    const step = byKey.get(key);
    if (!step) continue;
    const current = depth.get(key) ?? 0;

    for (const target of stepTargets(step)) {
      if (!byKey.has(target) || depth.has(target)) continue;
      depth.set(target, current + 1);
      queue.push(target);
    }
  }

  const unreachable = steps.filter((step) => !depth.has(step.key));
  const maxDepth = Math.max(0, ...Array.from(depth.values()));
  for (const step of unreachable) depth.set(step.key, maxDepth + 1);

  const rows = new Map<number, number>();
  for (const step of steps) {
    const column = depth.get(step.key) ?? 0;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    positions[step.key] = { x: column * COLUMN, y: row * ROW };
  }

  return positions;
}

/**
 * Structural problems that make a saved flow unrunnable. Node-specific
 * settings (text, buttons, API…) are validated by the phase that adds them.
 */
export function graphIssues(
  steps: FlowStepSnapshot[],
  entryKey: string | null,
  flows: FlowOption[] = [],
): FlowIssue[] {
  const issues: FlowIssue[] = [];
  const add = (
    stepKey: string | null,
    message: string,
    scope?: FlowIssue["scope"],
  ) => {
    issues.push({ stepKey, message, ...(scope ? { scope } : {}) });
  };

  if (steps.length === 0) {
    add(null, "Add at least one node before saving.", "entry");
    return issues;
  }

  const byKey = new Map<string, FlowStepSnapshot>();
  for (const step of steps) {
    if (byKey.has(step.key)) {
      add(step.key, "Two nodes share the same key. Delete one of them.");
    }
    byKey.set(step.key, step);
  }

  const entry =
    entryKey && byKey.has(entryKey) ? byKey.get(entryKey) ?? null : null;
  if (!entryKey) {
    add(null, "Connect the Start node to the first node.", "entry");
  } else if (!entry) {
    add(null, "The Start node points to a deleted node. Reconnect it.", "entry");
  }

  const stepKeys = new Set(byKey.keys());
  for (const step of steps) {
    for (const output of stepOutputs(step)) {
      const resolved = resolveOutputTarget(step, output, stepKeys, flows);
      if (!resolved) continue;
      if (
        step.type === "stripe_checkout" &&
        (output === "success" || output === "cancelled")
      ) {
        // Stripe target validation reports missing/self node or flow targets.
        continue;
      }
      if (resolved.kind === "flow") {
        if (!flows.some((flow) => flow.id === resolved.flowId)) {
          add(
            step.key,
            `The “${outputLabel(step, output)}” output points to a deleted flow.`,
          );
        }
        continue;
      }
      if (resolved.kind === "missing" || !byKey.has(resolved.key)) {
        add(
          step.key,
          `The “${outputLabel(step, output)}” output points to a deleted node.`,
        );
      }
    }
  }

  // Reachability: every node must be reachable from the Start node.
  if (entry) {
    const reachable = new Set<string>();
    const queue: string[] = [entry.key];
    while (queue.length > 0) {
      const key = queue.shift() as string;
      if (reachable.has(key)) continue;
      reachable.add(key);
      const step = byKey.get(key);
      if (!step) continue;
      for (const target of stepTargets(step)) {
        if (byKey.has(target) && !reachable.has(target)) queue.push(target);
      }
    }

    for (const step of steps) {
      if (!reachable.has(step.key)) {
        add(step.key, "This node is unreachable from the Start node.");
      }
    }
  }

  // Loops (including self-loops) make a run impossible to finish.
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const inCycle = new Set<string>();

  function visit(key: string) {
    const current = state.get(key) ?? 0;
    if (current === 1) {
      const index = stack.indexOf(key);
      if (index >= 0) {
        for (const entryKeyInStack of stack.slice(index)) {
          inCycle.add(entryKeyInStack);
        }
      }
      return;
    }
    if (current === 2) return;

    state.set(key, 1);
    stack.push(key);

    const step = byKey.get(key);
    if (step) {
      for (const target of stepTargets(step)) {
        if (byKey.has(target)) visit(target);
      }
    }

    stack.pop();
    state.set(key, 2);
  }

  for (const step of steps) visit(step.key);

  for (const key of inCycle) {
    add(key, "This node is part of a loop. A flow must run in one direction.");
  }

  return issues;
}

/** True when a node type is a flow end (no outgoing connection is required). */
export function isTerminal(type: FlowStepType): boolean {
  return FLOW_NODE_META[type].outputs.length === 0;
}

/** Small label under the node title in the canvas. */
export function genericStepSummary(step: FlowStepSnapshot): string {
  const clip = (value: string, max = 80) =>
    value.length > max ? `${value.slice(0, max - 1)}…` : value;

  if (step.type === "text") {
    const text = readTextConfig(step.config).text.trim();
    return text ? clip(text) : "No text yet";
  }
  if (step.type === "buttons") {
    const config = readButtonsConfig(step.config);
    return `${config.buttons.length} button${
      config.buttons.length === 1 ? "" : "s"
    }${config.text ? ` · ${clip(config.text, 50)}` : ""}`;
  }
  if (step.type === "quick_replies") {
    const config = readQuickRepliesConfig(step.config);
    return `${config.replies.length} quick repl${
      config.replies.length === 1 ? "y" : "ies"
    }${config.text ? ` · ${clip(config.text, 50)}` : ""}`;
  }
  if (isMediaNodeType(step.type)) {
    const config = readMediaConfig(step.config);
    if (!config.url) return "No file yet";
    return config.caption || config.fileName || clip(config.url, 60);
  }
  if (step.type === "link") {
    const config = readLinkConfig(step.config);
    return config.title || (config.url ? clip(config.url, 60) : "No URL yet");
  }
  if (step.type === "card") {
    return readCardConfig(step.config).title || "Untitled card";
  }
  if (step.type === "carousel") {
    const count = readCarouselConfig(step.config).cards.length;
    return `${count} card${count === 1 ? "" : "s"}`;
  }
  if (step.type === "list") {
    const count = readListConfig(step.config).items.length;
    return `${count} item${count === 1 ? "" : "s"}`;
  }
  if (step.type === "embed") {
    const config = readEmbedConfig(step.config);
    return config.mode === "html"
      ? "Custom HTML"
      : config.url
        ? clip(config.url, 60)
        : "No embed yet";
  }
  if (step.type === "typing_delay") {
    return `${readTypingDelayConfig(step.config).seconds}s delay`;
  }
  if (step.type === "condition") {
    const count = step.branches?.rules?.length ?? 0;
    return `${count} rule${count === 1 ? "" : "s"} + else`;
  }
  if (step.type === "set_variable") {
    const config = readSetVariableConfig(step.config);
    return config.variable ? `Set {${config.variable}}` : "No target yet";
  }
  if (step.type === "ai") {
    const config = readAiNodeConfig(step.config);
    return config.mode === "text"
      ? config.variable
        ? `AI → {${config.variable}}`
        : "AI text, no target"
      : `AI · ${config.fields.length} field${
          config.fields.length === 1 ? "" : "s"
        }`;
  }
  if (step.type === "api_request") {
    const config = readApiRequestConfig(step.config);
    return config.url
      ? `${config.method} ${clip(config.url, 55)}`
      : `${config.method} · no URL`;
  }
  if (step.type === "update_contact") {
    const config = readUpdateContactConfig(step.config);
    const parts = [
      `${config.values.length} value${config.values.length === 1 ? "" : "s"}`,
      config.addTags.length ? `+${config.addTags.length} tag` : "",
      config.removeTags.length ? `-${config.removeTags.length} tag` : "",
    ].filter(Boolean);
    return parts.join(" · ") || "No changes yet";
  }
  if (step.type === "send_email") {
    const config = readSendEmailConfig(step.config);
    if (config.to === "owner") return "Email the owner";
    if (config.to === "contact") return "Email the contact";
    return config.customEmail
      ? `Email ${clip(config.customEmail, 40)}`
      : "Email a custom address";
  }
  if (step.type === "handoff") {
    const config = readHandoffConfig(step.config);
    return config.message ? clip(config.message, 60) : "Pause the bot";
  }
  if (step.type === "stripe_checkout") {
    const config = readStripeCheckoutConfig(step.config);
    return config.priceLabel || config.priceId || "No Stripe price yet";
  }
  if (step.type === "run_flow") {
    const target =
      typeof step.config.flowId === "string" ? step.config.flowId.trim() : "";
    return target ? "Run another flow" : "No flow selected";
  }

  return "";
}

/** Removes every link to a deleted node. */
export function pruneStepReferences(
  steps: FlowStepSnapshot[],
  removedKey: string,
): FlowStepSnapshot[] {
  return steps.map((step) => {
    const branches = step.branches
      ? {
          else: step.branches.else === removedKey ? null : step.branches.else,
          success:
            step.branches.success === removedKey
              ? null
              : step.branches.success,
          error:
            step.branches.error === removedKey ? null : step.branches.error,
          ...(step.branches.rules
            ? {
                rules: step.branches.rules.map((rule) =>
                  rule.next === removedKey ? { ...rule, next: "" } : rule,
                ),
              }
            : {}),
        }
      : null;

    let config = step.config;
    if (step.type === "stripe_checkout") {
      const checkout = readStripeCheckoutConfig(step.config);
      const afterPaymentFlowId =
        checkout.afterPaymentFlowId === removedKey
          ? ""
          : checkout.afterPaymentFlowId;
      const cancelledFlowId =
        checkout.cancelledFlowId === removedKey
          ? ""
          : checkout.cancelledFlowId;
      if (
        afterPaymentFlowId !== checkout.afterPaymentFlowId ||
        cancelledFlowId !== checkout.cancelledFlowId
      ) {
        config = {
          ...step.config,
          afterPaymentFlowId,
          cancelledFlowId,
        };
      }
    }

    return {
      ...step,
      config,
      nextKey: step.nextKey === removedKey ? null : step.nextKey,
      branches,
    };
  });
}
