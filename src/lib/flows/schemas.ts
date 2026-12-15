/**
 * API payloads for the Variables tab.
 */

import { z } from "zod";

import {
  CONDITION_OPERATORS,
  FLOW_PARAMETER_TYPES,
  FLOW_STEP_TYPES,
  FLOW_TRIGGER_TYPES,
} from "@/lib/flows/types";
import { VARIABLE_NAME_PATTERN } from "@/lib/flows/variables";

const displayName = z
  .string()
  .trim()
  .min(1, "Enter a variable name.")
  .max(60, "Keep the name under 60 characters.");

const attributeType = z.enum(FLOW_PARAMETER_TYPES);

const variableValue = z
  .string()
  .max(2_000, "Keep the value under 2,000 characters.");

export const createContactAttributeSchema = z.object({
  name: displayName,
  type: attributeType.default("text"),
});

/** No defaults: a rename must never reset the type. */
export const updateContactAttributeSchema = z.object({
  name: displayName.optional(),
  type: attributeType.optional(),
});

export const createBotVariableSchema = z.object({
  name: displayName,
  value: variableValue.default(""),
});

export const updateBotVariableSchema = z.object({
  name: displayName.optional(),
  value: variableValue.optional(),
});

/** A flow variable is referenced directly as `{key}`. */
export const flowVariableNameSchema = z
  .string()
  .trim()
  .min(1, "Enter a variable name.")
  .max(40, "Keep the variable name under 40 characters.")
  .regex(
    VARIABLE_NAME_PATTERN,
    "Use letters, digits and underscores, starting with a letter or underscore.",
  );

// ---------------------------------------------------------------------------
// Flows (list + builder Save)
// ---------------------------------------------------------------------------

const flowName = z
  .string()
  .trim()
  .min(1, "Give this flow a name.")
  .max(80, "Keep the flow name under 80 characters.");

const triggerName = z
  .string()
  .trim()
  .max(80, "Keep the trigger name under 80 characters.")
  .default("");

const triggerDescription = z
  .string()
  .trim()
  .max(500, "Keep the trigger description under 500 characters.")
  .default("");

const parameterKey = z
  .string()
  .trim()
  .regex(
    /^[A-Za-z0-9_-]{1,64}$/,
    "A parameter key can only use letters, digits, dashes and underscores.",
  );

export const flowTriggerParameterSchema = z.object({
  key: parameterKey,
  name: z
    .string()
    .trim()
    .min(1, "Every parameter needs a name.")
    .max(80, "Keep the parameter name under 80 characters."),
  description: z
    .string()
    .trim()
    .min(1, "Every parameter needs a description.")
    .max(300, "Keep the parameter description under 300 characters."),
  type: z.enum(FLOW_PARAMETER_TYPES),
  variable: z
    .string()
    .trim()
    .regex(
      VARIABLE_NAME_PATTERN,
      "Choose a valid variable for this parameter.",
    ),
});

const flowBranchesSchema = z
  .object({
    else: z.string().trim().max(64).nullable().optional().default(null),
    success: z.string().trim().max(64).nullable().optional().default(null),
    error: z.string().trim().max(64).nullable().optional().default(null),
    rules: z
      .array(
        z.object({
          id: z.string().trim().min(1).max(64),
          variable: z.string().trim().max(40).default(""),
          operator: z.enum(CONDITION_OPERATORS).default("equals"),
          value: z.string().max(500).optional(),
          otherVariable: z.string().trim().max(40).optional(),
          next: z.string().trim().max(64).default(""),
        }),
      )
      .max(20)
      .optional(),
  })
  .nullable()
  .optional()
  .default(null);

export const flowStepSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1, "Every node needs a key.")
    .max(64, "A node key must be 64 characters or fewer."),
  type: z.enum(FLOW_STEP_TYPES),
  position: z.number().int().min(0).max(10_000).default(0),
  x: z.number().finite().min(-200_000).max(200_000).default(0),
  y: z.number().finite().min(-200_000).max(200_000).default(0),
  config: z.record(z.string(), z.unknown()).default({}),
  nextKey: z.string().trim().max(64).nullable().optional().default(null),
  branches: flowBranchesSchema,
});

const flowTriggerSchema = z.object({
  triggerType: z.enum(FLOW_TRIGGER_TYPES).default("none"),
  triggerName: triggerName,
  triggerDescription: triggerDescription,
  triggerParameters: z.array(flowTriggerParameterSchema).max(50).default([]),
});

export const saveFlowDraftSchema = flowTriggerSchema.extend({
  name: flowName,
  entryKey: z.string().trim().max(64).nullable().optional().default(null),
  startX: z.number().finite().min(-200_000).max(200_000).optional(),
  startY: z.number().finite().min(-200_000).max(200_000).optional(),
  steps: z.array(flowStepSchema).max(300).default([]),
});

export const saveFlowSchema = saveFlowDraftSchema.extend({
  active: z.boolean().default(true),
});

export const setFlowActiveSchema = z.object({
  active: z.boolean(),
});

export const createFlowSchema = z.object({
  name: flowName.default("New flow"),
});

export type SaveFlowDraftPayload = z.infer<typeof saveFlowDraftSchema>;
export type SaveFlowPayload = z.infer<typeof saveFlowSchema>;
export type SaveFlowStepPayload = z.infer<typeof flowStepSchema>;
