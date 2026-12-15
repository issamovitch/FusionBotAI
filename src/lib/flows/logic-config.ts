/**
 * Settings of the Phase 6 logic nodes: Set variable, AI and API request.
 * Condition rules live in `FlowStepBranches.rules`.
 */

import { z } from "zod";

export const SET_VARIABLE_MODES = ["value", "variable", "formula"] as const;
export type SetVariableMode = (typeof SET_VARIABLE_MODES)[number];

export const setVariableNodeConfigSchema = z.object({
  variable: z.string().max(40).default(""),
  mode: z.enum(SET_VARIABLE_MODES).default("value"),
  /** Literal/template value or a numeric formula. */
  value: z.string().max(2_000).default(""),
  /** Source variable when mode is "variable". */
  source: z.string().max(40).default(""),
});

export const AI_FIELD_TYPES = ["text", "number", "yes_no", "choice"] as const;
export type AiFieldType = (typeof AI_FIELD_TYPES)[number];

export const AI_FIELD_TYPE_LABELS: Record<AiFieldType, string> = {
  text: "Text",
  number: "Number",
  yes_no: "Yes / No",
  choice: "Fixed list",
};

export const aiNodeFieldSchema = z.object({
  key: z
    .string()
    .max(64)
    .refine(
      (value) => value.trim().length > 0,
      "Every AI field needs an internal key.",
    )
    .refine(
      (value) => /^[A-Za-z0-9_-]+$/.test(value.trim()),
      "Use letters, digits, dashes and underscores.",
    ),
  name: z.string().max(80).default(""),
  description: z.string().max(300).default(""),
  variable: z.string().max(40).default(""),
  type: z.enum(AI_FIELD_TYPES).default("text"),
  /** Allowed values when type is "choice". */
  choices: z
    .array(
      z
        .string()
        .max(80)
        .refine((value) => value.trim().length > 0),
    )
    .max(20)
    .default([]),
});

export const aiNodeConfigSchema = z.object({
  mode: z.enum(["text", "fields"]).default("text"),
  prompt: z
    .string()
    .max(4_000, "Keep the prompt under 4,000 characters.")
    .refine((value) => value.trim().length > 0, "Write the prompt for the AI."),
  /** Target variable when mode is "text". */
  variable: z.string().max(40).default(""),
  fields: z.array(aiNodeFieldSchema).max(20).default([]),
  /** Adds the last 20 chat messages to the AI node prompt. */
  includeHistory: z.boolean().default(true),
});

export const apiHeaderSchema = z.object({
  key: z.string().max(100).default(""),
  value: z.string().max(2_000).default(""),
});

export const apiMappingSchema = z.object({
  /** Dot path in the JSON response, e.g. `data.order.id`. Empty = whole body. */
  source: z.string().max(200).default(""),
  variable: z.string().max(40).default(""),
});

export const API_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;
export type ApiMethod = (typeof API_METHODS)[number];

export const apiRequestNodeConfigSchema = z.object({
  method: z.enum(API_METHODS).default("GET"),
  url: z.string().max(2_000).default(""),
  headers: z.array(apiHeaderSchema).max(20).default([]),
  bodyType: z.enum(["none", "json", "text"]).default("none"),
  body: z.string().max(20_000).default(""),
  timeoutSeconds: z.coerce.number().int().min(1).max(20).default(10),
  /** Optional variable that receives the raw response text. */
  responseVariable: z.string().max(40).default(""),
  mappings: z.array(apiMappingSchema).max(20).default([]),
});

export type SetVariableNodeConfig = z.infer<typeof setVariableNodeConfigSchema>;
export type AiNodeField = z.infer<typeof aiNodeFieldSchema>;
export type AiNodeConfig = z.infer<typeof aiNodeConfigSchema>;
export type ApiHeader = z.infer<typeof apiHeaderSchema>;
export type ApiMapping = z.infer<typeof apiMappingSchema>;
export type ApiRequestNodeConfig = z.infer<typeof apiRequestNodeConfigSchema>;

function asRecord(config: unknown): Record<string, unknown> {
  return config && typeof config === "object" && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};
}

function asText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function asFiniteNumber(value: unknown, fallback: number): number {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return fallback;
}

export function readSetVariableConfig(config: unknown): SetVariableNodeConfig {
  const raw = asRecord(config);
  return {
    variable: asText(raw.variable),
    mode: SET_VARIABLE_MODES.includes(
      raw.mode as (typeof SET_VARIABLE_MODES)[number],
    )
      ? (raw.mode as SetVariableNodeConfig["mode"])
      : "value",
    value: asText(raw.value),
    source: asText(raw.source),
  };
}

export function readAiNodeConfig(config: unknown): AiNodeConfig {
  const raw = asRecord(config);
  const rawFields = Array.isArray(raw.fields) ? raw.fields : [];
  const fields: AiNodeField[] = rawFields.map((entry) => {
    const field =
      entry && typeof entry === "object" && !Array.isArray(entry)
        ? (entry as Record<string, unknown>)
        : {};
    return {
      key: asText(field.key),
      name: asText(field.name),
      description: asText(field.description),
      variable: asText(field.variable),
      type: AI_FIELD_TYPES.includes(field.type as AiFieldType)
        ? (field.type as AiFieldType)
        : "text",
      choices: Array.isArray(field.choices)
        ? field.choices.filter(
            (choice): choice is string => typeof choice === "string",
          )
        : [],
    };
  });

  return {
    mode: raw.mode === "fields" ? "fields" : "text",
    prompt: asText(raw.prompt),
    variable: asText(raw.variable),
    fields,
    includeHistory:
      typeof raw.includeHistory === "boolean" ? raw.includeHistory : true,
  };
}

export function readApiRequestConfig(config: unknown): ApiRequestNodeConfig {
  const raw = asRecord(config);
  const headers: ApiHeader[] = Array.isArray(raw.headers)
    ? raw.headers.map((entry) => {
        const header =
          entry && typeof entry === "object" && !Array.isArray(entry)
            ? (entry as Record<string, unknown>)
            : {};
        return { key: asText(header.key), value: asText(header.value) };
      })
    : [];
  const mappings: ApiMapping[] = Array.isArray(raw.mappings)
    ? raw.mappings.map((entry) => {
        const mapping =
          entry && typeof entry === "object" && !Array.isArray(entry)
            ? (entry as Record<string, unknown>)
            : {};
        return {
          source: asText(mapping.source),
          variable: asText(mapping.variable),
        };
      })
    : [];

  return {
    method: API_METHODS.includes(raw.method as ApiMethod)
      ? (raw.method as ApiMethod)
      : "GET",
    url: asText(raw.url),
    headers,
    bodyType: raw.bodyType === "json" || raw.bodyType === "text" ? raw.bodyType : "none",
    body: asText(raw.body),
    timeoutSeconds: asFiniteNumber(raw.timeoutSeconds, 10),
    responseVariable: asText(raw.responseVariable),
    mappings,
  };
}

/** Interpolates then evaluates a small arithmetic expression. */
export function evaluateFormula(expression: string): string {
  const tokens = expression.match(/\d+(?:\.\d+)?|[()+\-*/%]/g);
  if (!tokens || tokens.join("") !== expression.replace(/\s+/g, "")) {
    return expression;
  }

  let index = 0;
  function peek(): string | undefined {
    return tokens?.[index];
  }
  function next(): string | undefined {
    index += 1;
    return tokens?.[index - 1];
  }

  function primary(): number | null {
    const token = peek();
    if (token === undefined) return null;
    if (token === "(") {
      next();
      const value = additive();
      if (next() !== ")") return null;
      return value;
    }
    if (token === "-") {
      next();
      const value = primary();
      return value === null ? null : -value;
    }
    if (/^\d/.test(token)) {
      next();
      return Number(token);
    }
    return null;
  }

  function multiplicative(): number | null {
    let value = primary();
    if (value === null) return null;
    while (peek() === "*" || peek() === "/" || peek() === "%") {
      const operator = next();
      const right = primary();
      if (right === null) return null;
      if (operator === "*") value *= right;
      else if (operator === "/") {
        if (right === 0) return null;
        value /= right;
      } else {
        if (right === 0) return null;
        value %= right;
      }
    }
    return value;
  }

  function additive(): number | null {
    let value = multiplicative();
    if (value === null) return null;
    while (peek() === "+" || peek() === "-") {
      const operator = next();
      const right = multiplicative();
      if (right === null) return null;
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }

  const result = additive();
  if (result === null || index !== tokens.length) return expression;
  return String(Number.isFinite(result) ? result : expression);
}
