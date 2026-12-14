/**
 * API payloads for the Variables tab.
 */

import { z } from "zod";

import { FLOW_PARAMETER_TYPES } from "@/lib/flows/types";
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
