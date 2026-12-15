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

export function readTextConfig(config: unknown): TextNodeConfig {
  const parsed = textNodeConfigSchema.safeParse(asRecord(config));
  return parsed.success ? parsed.data : { text: "" };
}

export function readButtonsConfig(config: unknown): ButtonsNodeConfig {
  const parsed = buttonsNodeConfigSchema.safeParse(asRecord(config));
  if (!parsed.success) return { text: "", buttons: [] };
  return {
    text: parsed.data.text,
    buttons: parsed.data.buttons as FlowButton[],
  };
}

export function readQuickRepliesConfig(
  config: unknown,
): QuickRepliesNodeConfig {
  const parsed = quickRepliesNodeConfigSchema.safeParse(asRecord(config));
  if (!parsed.success) return { text: "", replies: [] };
  return {
    text: parsed.data.text,
    replies: parsed.data.replies as FlowButton[],
  };
}
