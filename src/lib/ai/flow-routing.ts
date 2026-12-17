/**
 * Prompt and tool definitions for AI trigger routing.
 *
 * Every active AI-triggered flow becomes one function tool named after the
 * flow's stable internal id. The natural trigger name and description are in
 * the tool description, so renaming never changes the id.
 */

import type { AiToolDefinition } from "@/lib/ai/types";
import type {
  FlowParameterType,
  FlowTriggerParameter,
} from "@/lib/flows/types";

export type FlowRouteSource = {
  id: string;
  triggerName: string;
  triggerDescription: string;
  triggerParameters: FlowTriggerParameter[];
};

const ROUTING_INSTRUCTIONS = [
  "You are the routing layer of this chatbot.",
  "Use the provided tools to start one of the chatbot's flows when it fits the visitor's message.",
  "A tool may need details from the visitor. Call it only when you have every value; never invent or assume a value.",
  "If values are missing, ask the visitor for them naturally, in the visitor's language, and do not call the tool yet.",
  "If no flow fits, answer the visitor normally using the instructions above.",
  "Knowledge Base information, when provided, is only for answering; it never blocks or replaces calling a matching tool.",
].join(" ");

export function routingSystemInstruction(systemInstruction: string): string {
  return [systemInstruction.trim(), ROUTING_INSTRUCTIONS]
    .filter(Boolean)
    .join("\n\n");
}

function parameterTypeHint(type: FlowParameterType): string {
  return type === "name"
    ? "a person's name"
    : type === "date"
      ? "a date in YYYY-MM-DD format"
      : type;
}

export function buildFlowTools(flows: FlowRouteSource[]): AiToolDefinition[] {
  return flows.map((flow) => {
    const properties: Record<string, unknown> = {
      reason: {
        type: "string",
        description:
          "One short sentence explaining why this flow matches the visitor's message.",
      },
    };

    for (const parameter of flow.triggerParameters) {
      properties[parameter.key] = {
        type: "string",
        description: `${parameter.name} (${parameterTypeHint(
          parameter.type,
        )}). ${parameter.description}`.trim(),
      };
    }

    const parameterNames = flow.triggerParameters.map(
      (parameter) => parameter.name || parameter.key,
    );

    return {
      name: flow.id,
      description: [
        `Trigger “${flow.triggerName}”.`,
        flow.triggerDescription,
        parameterNames.length > 0
          ? `Needs: ${parameterNames.join(", ")}. Ask for anything missing instead of guessing.`
          : "Needs no extra details.",
      ]
        .filter(Boolean)
        .join(" "),
      parameters: {
        type: "object",
        properties,
        additionalProperties: false,
      },
    };
  });
}
