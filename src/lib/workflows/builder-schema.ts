/**
 * Validation for the builder's API payloads.
 *
 * Shapes are enforced here; *semantic* problems (dead ends, missing config,
 * invalid regex, loops) are reported by `validateDraft` and block the save.
 */

import { z } from "zod";

import {
  requiredFieldsSchema,
} from "@/lib/workflows/required-fields";
import { OPERATORS } from "@/lib/workflows/builder";

const key = z.string().trim().min(1).max(64);

const conditionRuleInput = z.object({
  variable: z.string().trim().max(60).default(""),
  operator: z.enum(OPERATORS).default("equals"),
  value: z.string().max(500).optional(),
  next: z.string().trim().max(64).default(""),
});

const branchesInput = z.object({
  rules: z.array(conditionRuleInput).max(20).optional(),
  else: z.string().trim().max(64).optional(),
});

export const stepInputSchema = z.object({
  key,
  type: z.enum(["message", "ask", "condition", "goto", "end"]),
  config: z.record(z.string(), z.unknown()).default({}),
  nextKey: z.string().trim().max(64).nullable().optional(),
  branches: branchesInput.nullable().optional(),
  x: z.number().finite().min(-200_000).max(200_000).default(0),
  y: z.number().finite().min(-200_000).max(200_000).default(0),
});

export const workflowSettingsSchema = z.object({
  name: z.string().trim().min(1, "The workflow needs a name").max(80),
  active: z.boolean().default(true),
  triggerType: z.enum(["conversation_start", "intent", "keyword"]).default("intent"),
  triggerDescription: z.string().trim().max(500).default(""),
  keywords: z.array(z.string().trim().min(1).max(80)).max(50).default([]),
  keywordMode: z.enum(["contains", "exact"]).default("contains"),
  requiredFields: requiredFieldsSchema.default([]),
});

export const saveWorkflowSchema = workflowSettingsSchema.extend({
  steps: z.array(stepInputSchema).max(100),
});

/** PATCH accepts settings only (the Flows list active toggle). */
export const patchWorkflowSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  active: z.boolean().optional(),
  triggerType: z.enum(["conversation_start", "intent", "keyword"]).optional(),
  triggerDescription: z.string().trim().max(500).optional(),
  keywords: z.array(z.string().trim().min(1).max(80)).max(50).optional(),
  keywordMode: z.enum(["contains", "exact"]).optional(),
  requiredFields: requiredFieldsSchema.optional(),
  steps: z.array(stepInputSchema).max(100).optional(),
});

export const createWorkflowSchema = z.object({
  name: z.string().trim().min(1, "Give the workflow a name").max(80),
  triggerType: z
    .enum(["conversation_start", "intent", "keyword"])
    .default("intent"),
});

export const createAttributeSchema = z.object({
  name: z.string().trim().min(1, "Attribute name is required").max(60),
  type: z.enum(["text", "email", "phone", "number"]).default("text"),
});

/** No defaults here: renaming must never reset the type. */
export const updateAttributeSchema = z.object({
  name: z.string().trim().min(1, "Attribute name is required").max(60).optional(),
  type: z.enum(["text", "email", "phone", "number"]).optional(),
});
