/**
 * Required-field contract shared by workflows, the AI router and the builder.
 *
 * A workflow can declare the values it needs before it starts (an order id,
 * an email…). The engine collects them one by one with the same validation,
 * retry prompts and contact save targets as an Ask step.
 */

import { z } from "zod";

import { validateAnswer } from "@/lib/workflows/logic";
import type { AskSaveTarget, AskStepConfig } from "@/lib/workflows/types";

export const REQUIRED_FIELD_TYPES = [
  "text",
  "name",
  "email",
  "phone",
  "number",
  "custom",
] as const;

export type RequiredFieldType = (typeof REQUIRED_FIELD_TYPES)[number];

export const contactSaveTargetSchema = z.union([
  z.object({ type: z.literal("variable") }),
  z.object({
    type: z.literal("contact_field"),
    field: z.enum(["firstName", "lastName", "email", "phone"]),
  }),
  z.object({
    type: z.literal("attribute"),
    attributeId: z.string().trim().min(1).max(64),
  }),
]);

const fieldName = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(
    /^[A-Za-z_][A-Za-z0-9_]*$/,
    "Field names must start with a letter and use letters, digits or underscores.",
  );

export const requiredFieldSchema = z.object({
  name: fieldName,
  /** Shown to visitors and given to the AI as the parameter description. */
  description: z.string().trim().max(300).optional(),
  type: z.enum(REQUIRED_FIELD_TYPES).optional().default("text"),
  /** Regex for `type: "custom"`; also validates AI-extracted values. */
  pattern: z.string().max(300).optional(),
  /** Question asked while collecting the value. */
  prompt: z.string().trim().max(500).optional(),
  /** Short re-ask after an invalid answer. */
  retryPrompt: z.string().trim().max(300).optional(),
  errorMessage: z.string().trim().max(300).optional(),
  /** Also write the collected value to the contact, like an Ask step. */
  saveTo: contactSaveTargetSchema.optional(),
});

export type RequiredField = z.infer<typeof requiredFieldSchema>;

export const requiredFieldsSchema = z.array(requiredFieldSchema).max(20);

/**
 * Reads `Workflow.requiredFields`, accepting both the Phase 1 shape
 * (`["name", "email"]`) and the structured Phase 3 shape.
 */
export function parseRequiredFields(value: unknown): RequiredField[] {
  if (!Array.isArray(value)) return [];

  const seen = new Set<string>();
  const fields: RequiredField[] = [];

  for (const item of value.slice(0, 20)) {
    let field: RequiredField | null = null;

    if (typeof item === "string") {
      const name = item.trim();
      if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
        field = { name, type: "text" };
      }
    } else {
      const parsed = requiredFieldSchema.safeParse(item);
      if (parsed.success) field = parsed.data;
    }

    if (!field || seen.has(field.name)) continue;
    seen.add(field.name);
    fields.push(field);
  }

  return fields;
}

/** Converts a required field into the Ask config used by `validateAnswer`. */
export function requiredFieldAsAskConfig(field: RequiredField): AskStepConfig {
  const type = field.type ?? "text";
  const label = field.name.replace(/_/g, " ");

  const config: AskStepConfig = {
    field: field.name,
    type: type === "number" ? "custom" : type,
    prompt: field.prompt ?? `What's your ${label}?`,
    pattern: field.pattern,
    errorMessage: field.errorMessage,
    retryPrompt: field.retryPrompt,
  };

  if (type === "number" && !field.pattern) {
    config.pattern = "^-?\\d+(\\.\\d+)?$";
  }

  return config;
}

/** Reads a save target from parsed JSON without trusting its shape. */
export function parseSaveTarget(value: unknown): AskSaveTarget | undefined {
  const parsed = contactSaveTargetSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Strips values that are not valid for their field. */
export function sanitizeRequiredValues(
  fields: RequiredField[],
  values: Record<string, unknown>,
): Record<string, string> {
  const output: Record<string, string> = {};

  for (const field of fields) {
    const raw = values[field.name];
    if (typeof raw !== "string") continue;

    const candidate = raw.trim().slice(0, 1000);
    if (!candidate) continue;

    const value = validateFieldValue(field, candidate);
    if (value) output[field.name] = value;
  }

  return output;
}

/**
 * Field-level validation shared with the engine. It delegates to the exact
 * function Ask steps use, so required fields accept/reject the same values and
 * respect the configured pattern and error message.
 */
export function validateFieldValue(
  field: RequiredField,
  value: string,
): string | null {
  const validation = validateAnswer(value, requiredFieldAsAskConfig(field));
  return validation.ok ? validation.value : null;
}
