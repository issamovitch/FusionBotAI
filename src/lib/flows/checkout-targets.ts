/**
 * Checkout confirmation targets.
 *
 * The After payment / If cancelled pickers can point at a node in the same
 * flow (stored as the raw step key) or at another flow (stored with the same
 * `flow:` prefix as Condition flow targets). Older rows stored a raw flow id;
 * they are still accepted and normalized by the editor select.
 */

import {
  FLOW_TARGET_PREFIX,
  flowTargetId,
  flowTargetValue,
} from "@/lib/flows/types";

export type CheckoutTarget =
  | { kind: "flow"; flowId: string }
  | { kind: "node"; flowId: string; nodeKey: string };

export type CheckoutTargetResolution =
  | { ok: true; target: CheckoutTarget | null }
  | { ok: false; reason: "self" | "missing" };

/** Converts legacy raw flow ids to their `flow:` select value. */
export function normalizeCheckoutTargetValue(
  value: string,
  flows: ReadonlyArray<{ id: string }>,
): string {
  const trimmed = value.trim();
  if (!trimmed || trimmed.startsWith(FLOW_TARGET_PREFIX)) return trimmed;
  return flows.some((flow) => flow.id === trimmed)
    ? flowTargetValue(trimmed)
    : trimmed;
}

export function resolveCheckoutTarget({
  value,
  currentFlowId,
  nodeKey,
  stepKeys,
  flows,
}: {
  value: string;
  currentFlowId: string;
  /** The Checkout node itself; selecting it would re-run this checkout. */
  nodeKey?: string;
  stepKeys: ReadonlySet<string>;
  flows: ReadonlyArray<{ id: string }>;
}): CheckoutTargetResolution {
  const trimmed = value.trim();
  if (!trimmed) return { ok: true, target: null };

  const targetFlowId = flowTargetId(trimmed);
  if (targetFlowId) {
    if (!flows.some((flow) => flow.id === targetFlowId)) {
      return { ok: false, reason: "missing" };
    }
    return { ok: true, target: { kind: "flow", flowId: targetFlowId } };
  }

  if (stepKeys.has(trimmed)) {
    if (nodeKey && trimmed === nodeKey) {
      return { ok: false, reason: "self" };
    }
    return {
      ok: true,
      target: { kind: "node", flowId: currentFlowId, nodeKey: trimmed },
    };
  }

  // Backwards compatibility: older configs stored a flow id without prefix.
  if (flows.some((flow) => flow.id === trimmed)) {
    return { ok: true, target: { kind: "flow", flowId: trimmed } };
  }

  return { ok: false, reason: "missing" };
}
