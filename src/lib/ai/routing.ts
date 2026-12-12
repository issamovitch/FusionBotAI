/**
 * Provider-independent routing prompts and parsers.
 *
 * Gemini and OpenAI receive exactly the same instructions, tool schemas and
 * JSON schemas, and their output is parsed by the same zod validators. That is
 * what keeps routing, extracted fields and fallbacks identical across providers.
 */

import { z } from "zod";

import type {
  IntentRouteDecision,
  TopicChangeDecision,
  WorkflowHistoryEntry,
  WorkflowSnapshot,
} from "@/lib/workflows/types";

export const ROUTING_INSTRUCTIONS = [
  "You can start one of the available workflows by calling its function.",
  "Call a workflow function only when the visitor's message clearly matches that workflow's description.",
  "Fill every workflow parameter you can find anywhere in the conversation (the visitor often typed the order number earlier).",
  "Never invent a value: leave a parameter out when it is not in the conversation.",
  "If no workflow matches, answer the visitor normally using the knowledge base.",
].join(" ");

export function routingSystemInstruction(systemInstruction: string): string {
  return [systemInstruction, ROUTING_INSTRUCTIONS].filter(Boolean).join("\n\n");
}

export type WorkflowToolDefinition = {
  /** Provider tool name, stable across providers (run_workflow_1, …). */
  name: string;
  workflow: WorkflowSnapshot;
  description: string;
  /** JSON schema of the tool arguments. */
  parameters: Record<string, unknown>;
};

export function buildWorkflowTools(
  workflows: WorkflowSnapshot[],
): WorkflowToolDefinition[] {
  return workflows.map((workflow, index) => {
    const properties: Record<string, unknown> = {
      reason: {
        type: "string",
        description:
          "One short sentence explaining why this workflow matches the visitor's message.",
      },
    };

    for (const field of workflow.requiredFields) {
      properties[field.name] = {
        type: "string",
        description:
          field.description ||
          `The visitor's ${field.name.replace(/_/g, " ")}.`,
      };
    }

    return {
      name: `run_workflow_${index + 1}`,
      workflow,
      description: `${workflow.name}: ${workflow.triggerDescription}`,
      parameters: {
        type: "object",
        properties,
        required: ["reason"],
        additionalProperties: false,
      },
    };
  });
}

const reasonSchema = z.string().trim().max(500).optional();
const fieldValueSchema = z.string().trim().min(1).max(1000);

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

/**
 * Reads a function/tool call. Names that are not in the list (model
 * hallucination) and malformed arguments produce null, never a workflow.
 */
export function parseToolCall(
  tools: WorkflowToolDefinition[],
  call: { name?: string; args?: unknown } | null | undefined,
): IntentRouteDecision | null {
  if (!call?.name) return null;

  const tool = tools.find((entry) => entry.name === call.name);
  if (!tool) return null;

  const args = isRecord(call.args) ? call.args : {};

  const reason = reasonSchema.safeParse(args.reason);
  const fields: Record<string, string> = {};
  for (const field of tool.workflow.requiredFields) {
    const value = fieldValueSchema.safeParse(args[field.name]);
    if (value.success) fields[field.name] = value.data;
  }

  return {
    kind: "workflow",
    workflowId: tool.workflow.id,
    reason: reason.success ? reason.data : undefined,
    fields,
  };
}

const answerSchema = z.string().trim().min(1).max(8000);

/** Validates a normal answer; null means "nothing usable, fall back". */
export function parseAnswerText(text: string | null | undefined): string | null {
  const parsed = answerSchema.safeParse(text ?? "");
  return parsed.success ? parsed.data : null;
}

/** Conversation sent to the router; the current message is always present. */
export function routingHistory(
  history: WorkflowHistoryEntry[],
  message: string,
): Array<{ role: "user" | "assistant"; content: string }> {
  const entries =
    history.length > 0
      ? history
      : [{ role: "user" as const, content: message }];

  return entries
    .filter((entry) => entry.content.trim())
    .map((entry) => ({
      role: entry.role === "user" ? "user" : "assistant",
      content: entry.content,
    }));
}

export const TOPIC_CHANGE_SCHEMA = {
  type: "object",
  properties: {
    cancel: { type: "boolean" },
    reason: { type: "string" },
  },
  required: ["cancel", "reason"],
  additionalProperties: false,
} as const;

export function topicChangePrompt({
  workflowName,
  question,
  message,
  history,
}: {
  workflowName: string;
  question: string;
  message: string;
  history: WorkflowHistoryEntry[];
}): string {
  // The current visitor message is passed separately; drop it from the
  // transcript when the caller already included it.
  const context = history.filter(
    (entry, index) =>
      !(
        index === history.length - 1 &&
        entry.role === "user" &&
        entry.content.trim() === message.trim()
      ),
  );

  const transcript = context
    .slice(-6)
    .map(
      (entry) =>
        `${entry.role === "user" ? "Visitor" : "Bot"}: ${entry.content}`,
    )
    .join("\n");

  return [
    `A chatbot is running the workflow "${workflowName}". It is waiting for an answer to: "${question}"`,
    transcript ? `Recent conversation:\n${transcript}` : "",
    `Visitor's latest message: "${message}"`,
    "Decide whether the visitor is still answering that question (a typo or odd value still counts) or clearly doing something else.",
    "Cancel when the visitor changes topic, asks an unrelated question, asks for a human, or wants to stop/start over.",
    "Do NOT cancel when the message could plausibly be an answer to the question, even a malformed one.",
    'Reply with JSON only: {"cancel": true, "reason": "short reason"} or {"cancel": false, "reason": ""}.',
  ]
    .filter(Boolean)
    .join("\n\n");
}

const topicChangeSchema = z.object({
  cancel: z.boolean(),
  reason: z.string().trim().max(200).optional(),
});

/** Parses the escape-check JSON. Anything malformed means "keep the run". */
export function parseTopicChange(text: string | null | undefined): TopicChangeDecision {
  const raw = (text ?? "").trim();
  if (!raw) return { cancel: false };

  try {
    const parsed = topicChangeSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return { cancel: false };
    return { cancel: parsed.data.cancel, reason: parsed.data.reason };
  } catch {
    return { cancel: false };
  }
}
