/**
 * Non-blocking Save warnings.
 *
 * A button or Run flow node may point at an inactive flow: that is a valid
 * configuration (the flow can be switched on later), so saving is allowed, but
 * the builder tells the user which flow will not run for visitors today.
 */

import { readStripeCheckoutConfig } from "@/lib/flows/action-config";
import { resolveCheckoutTarget } from "@/lib/flows/checkout-targets";
import {
  readCardConfig,
  readCarouselConfig,
  readTypingDelayConfig,
} from "@/lib/flows/content-config";
import {
  readButtonsConfig,
  readQuickRepliesConfig,
} from "@/lib/flows/node-config";
import { flowTargetId } from "@/lib/flows/types";
import type {
  FlowButton,
  FlowIssue,
  FlowOption,
  FlowStepSnapshot,
} from "@/lib/flows/types";

function stepButtons(step: FlowStepSnapshot): FlowButton[] {
  if (step.type === "buttons") return readButtonsConfig(step.config).buttons;
  if (step.type === "quick_replies") {
    return readQuickRepliesConfig(step.config).replies;
  }
  if (step.type === "card") return readCardConfig(step.config).buttons;
  if (step.type === "carousel") {
    return readCarouselConfig(step.config).cards.flatMap(
      (card) => card.buttons,
    );
  }
  return [];
}

function inactiveName(
  flowId: string,
  flows: FlowOption[],
): string | null {
  const flow = flows.find((entry) => entry.id === flowId);
  if (!flow || flow.active) return null;
  return flow.name;
}

/** Warnings for inactive button/Run flow targets, one per node + flow. */
export function flowWarnings(
  steps: FlowStepSnapshot[],
  flows: FlowOption[],
): FlowIssue[] {
  const warnings: FlowIssue[] = [];
  const seen = new Set<string>();
  const add = (stepKey: string, flowId: string, message: string) => {
    const signature = `${stepKey}:${flowId}`;
    if (seen.has(signature)) return;
    seen.add(signature);
    warnings.push({ stepKey, message });
  };

  for (const step of steps) {
    if (step.type === "condition") {
      const rules = step.branches?.rules ?? [];
      const targets: Array<{ label: string; target: string }> = [
        ...rules.map((rule, index) => ({
          label: `Rule ${index + 1}`,
          target: rule.next,
        })),
        ...(step.branches?.else
          ? [{ label: "Otherwise", target: step.branches.else }]
          : []),
      ];
      for (const entry of targets) {
        const flowId = flowTargetId(entry.target);
        if (!flowId) continue;
        const name = inactiveName(flowId, flows);
        if (name) {
          add(
            step.key,
            flowId,
            `${entry.label} goes to "${name}", which is inactive. Turn it on for this branch to work.`,
          );
        }
      }
      continue;
    }

    if (step.type === "run_flow") {
      const target =
        typeof step.config.flowId === "string"
          ? step.config.flowId.trim()
          : "";
      const name = target ? inactiveName(target, flows) : null;
      if (name) {
        add(
          step.key,
          target,
          `This node runs “${name}”, which is inactive. Turn it on for this step to work.`,
        );
      }
      continue;
    }

    if (step.type === "stripe_checkout") {
      const config = readStripeCheckoutConfig(step.config);
      const stepKeys = new Set(steps.map((entry) => entry.key));
      const targets: Array<{ label: string; value: string }> = [
        { label: "After payment", value: config.afterPaymentFlowId },
        { label: "If cancelled", value: config.cancelledFlowId },
      ];
      for (const entry of targets) {
        if (!entry.value.trim()) continue;
        const resolved = resolveCheckoutTarget({
          value: entry.value,
          currentFlowId: "",
          nodeKey: step.key,
          stepKeys,
          flows,
        });
        if (!resolved.ok || resolved.target?.kind !== "flow") continue;
        const targetFlowId = resolved.target.flowId;
        const name = inactiveName(targetFlowId, flows);
        if (name) {
          add(
            step.key,
            targetFlowId,
            `“${entry.label}” runs “${name}”, which is inactive. Turn it on for this payment branch to work.`,
          );
        }
      }
      continue;
    }

    for (const button of stepButtons(step)) {
      if (button.action.type !== "flow") continue;
      const name = inactiveName(button.action.flowId, flows);
      if (!name) continue;
      add(
        step.key,
        button.action.flowId,
        `“${button.label || "Button"}” runs “${name}”, which is inactive. Turn it on for this button to work.`,
      );
    }
  }

  let delayMs = 0;
  let firstDelayKey: string | null = null;
  for (const step of steps) {
    if (step.type !== "typing_delay") continue;
    if (!firstDelayKey) firstDelayKey = step.key;
    delayMs += readTypingDelayConfig(step.config).seconds * 1_000;
  }
  if (delayMs > 15_000) {
    warnings.push({
      stepKey: firstDelayKey,
      message: `Typing delays total ${(delayMs / 1_000).toFixed(
        1,
      )} s; the runtime uses at most 15 s per visitor event.`,
    });
  }

  return warnings;
}
