/**
 * Settings of the Phase 4 nodes: Text, Buttons and Quick replies.
 */

import { z } from "zod";

import { flowButtonSchema } from "@/lib/flows/message-payload";
import type { FlowButton } from "@/lib/flows/types";

export const textNodeConfigSchema = z.object({
  text: z
    .string()
    .max(4_000, "Keep the message under 4,000 characters.")
    .refine((value) => value.trim().length > 0, "Write the message text."),
});

export const buttonsNodeConfigSchema = z.object({
  text: z.string().max(4_000).default(""),
  buttons: z
    .array(flowButtonSchema)
    .min(1, "Add at least one button.")
    .max(10, "Keep it to 10 buttons."),
});

export const quickRepliesNodeConfigSchema = z.object({
  text: z.string().max(4_000).default(""),
  replies: z
    .array(flowButtonSchema)
    .min(1, "Add at least one quick reply.")
    .max(10, "Keep it to 10 quick replies."),
});

export type TextNodeConfig = { text: string };
export type ButtonsNodeConfig = { text: string; buttons: FlowButton[] };
export type QuickRepliesNodeConfig = {
  text: string;
  replies: FlowButton[];
};

function asRecord(config: unknown): Record<string, unknown> {
  return config && typeof config === "object" && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/**
 * Builders need to display partially filled configs while the user is typing.
 * The strict schemas above are only for Save/publish validation and runtime.
 */
export function readRawButtons(value: unknown): FlowButton[] {
  if (!Array.isArray(value)) return [];
  const result: FlowButton[] = [];

  for (const entry of value) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const button = entry as Record<string, unknown>;
    const rawAction =
      button.action &&
      typeof button.action === "object" &&
      !Array.isArray(button.action)
        ? (button.action as Record<string, unknown>)
        : null;
    const action: FlowButton["action"] =
      rawAction?.type === "flow"
        ? { type: "flow", flowId: asText(rawAction.flowId) }
        : { type: "url", url: asText(rawAction?.url) };

    const rawSave =
      button.save &&
      typeof button.save === "object" &&
      !Array.isArray(button.save)
        ? (button.save as Record<string, unknown>)
        : null;
    let save: FlowButton["save"];
    if (rawSave?.target === "variable") {
      save = {
        target: "variable",
        variable: asText(rawSave.variable),
        value: asText(rawSave.value),
      };
    } else if (rawSave?.target === "contact_field") {
      save = {
        target: "contact_field",
        field: asText(rawSave.field),
        value: asText(rawSave.value),
      };
    }

    result.push({
      label: asText(button.label),
      action,
      ...(save ? { save } : {}),
    });
  }

  return result;
}

export function readTextConfig(config: unknown): TextNodeConfig {
  const raw = asRecord(config);
  return { text: asText(raw.text) };
}

export function readButtonsConfig(config: unknown): ButtonsNodeConfig {
  const raw = asRecord(config);
  return {
    text: asText(raw.text),
    buttons: readRawButtons(raw.buttons),
  };
}

export function readQuickRepliesConfig(
  config: unknown,
): QuickRepliesNodeConfig {
  const raw = asRecord(config);
  return {
    text: asText(raw.text),
    replies: readRawButtons(raw.replies),
  };
}
