import type {
  FlowTriggerSettings,
  FlowTriggerType,
} from "@/lib/flows/types";

export const TRIGGER_TYPE_LABELS: Record<FlowTriggerType, string> = {
  none: "None",
  conversation_start: "Conversation start",
  ai: "AI",
};

export function triggerSummary(trigger: Pick<
  FlowTriggerSettings,
  "triggerType" | "triggerName"
>): string {
  if (trigger.triggerType === "conversation_start") {
    return "Conversation start";
  }
  if (trigger.triggerType === "ai") {
    const name = trigger.triggerName.trim();
    return name ? `AI · ${name}` : "AI trigger · not named";
  }
  return "Button or flow only";
}
