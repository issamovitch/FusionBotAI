import type {
  AskStepConfig,
  ConditionRule,
  WorkflowBlock,
  WorkflowStepSnapshot,
} from "@/lib/workflows/types";

/** Replaces `{name}` / `{{name}}` with run variables. */
export function interpolate(
  text: string,
  variables: Record<string, unknown>,
): string {
  return text.replace(
    /\{\{\s*([\w.]+)\s*\}\}|\{\s*([\w.]+)\s*\}/g,
    (_match, double: string | undefined, single: string | undefined) => {
      const key = double ?? single ?? "";
      const value = variables[key];
      return value === null || value === undefined ? "" : String(value);
    },
  );
}

export function textFromBlocks(blocks: WorkflowBlock[] | undefined): string {
  if (!blocks?.length) return "";
  return blocks
    .filter((block): block is Extract<WorkflowBlock, { type: "text" }> =>
      block.type === "text",
    )
    .map((block) => block.text)
    .join("\n\n")
    .trim();
}

/** Interpolates variables in every text field of every block. */
export function interpolateBlocks(
  blocks: WorkflowBlock[] | undefined,
  variables: Record<string, unknown>,
): WorkflowBlock[] {
  if (!blocks?.length) return [];

  const URL_KEYS = new Set(["url", "imageUrl", "workflowId"]);

  function walk(value: unknown, key?: string): unknown {
    if (typeof value === "string") {
      return key && URL_KEYS.has(key) ? value : interpolate(value, variables);
    }
    if (Array.isArray(value)) return value.map((item) => walk(item));
    if (value && typeof value === "object") {
      const output: Record<string, unknown> = {};
      for (const [childKey, child] of Object.entries(value)) {
        output[childKey] = walk(child, childKey);
      }
      return output;
    }
    return value;
  }

  return blocks.map((block) => walk(block) as WorkflowBlock);
}

export type ValidationResult =
  | { ok: true; value: string }
  | { ok: false; error: string };

const NAME_PATTERN = /^[\p{L}\p{M}][\p{L}\p{M}\s.'-]{0,79}$/u;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^\+?[\d\s().-]+$/;

export function validateAnswer(
  input: string,
  config: AskStepConfig,
): ValidationResult {
  const value = input.trim();

  if (!value) {
    return { ok: false, error: "Please type an answer." };
  }

  const type = config.type ?? "text";
  const failure = (fallback: string): ValidationResult => ({
    ok: false,
    error: config.errorMessage?.trim() || fallback,
  });

  switch (type) {
    case "name":
      if (!NAME_PATTERN.test(value)) {
        return failure("Please enter a valid name.");
      }
      break;

    case "email":
      if (!EMAIL_PATTERN.test(value)) {
        return failure("Please enter a valid email address.");
      }
      break;

    case "phone": {
      const digits = value.replace(/\D/g, "");
      if (
        !PHONE_PATTERN.test(value) ||
        digits.length < 6 ||
        digits.length > 15
      ) {
        return failure("Please enter a valid phone number.");
      }
      break;
    }

    case "custom": {
      if (config.pattern) {
        try {
          if (!new RegExp(config.pattern).test(value)) {
            return failure("That answer doesn't look right. Please try again.");
          }
        } catch {
          return failure("This question isn't configured correctly.");
        }
      }
      break;
    }

    default:
      break;
  }

  return { ok: true, value };
}

export function ruleMatches(
  rule: ConditionRule,
  variables: Record<string, unknown>,
): boolean {
  const raw = variables[rule.variable];
  const actual = raw === null || raw === undefined ? "" : String(raw).trim();
  const expected = (rule.value ?? "").trim();

  switch (rule.operator) {
    case "exists":
      return actual.length > 0;
    case "not_exists":
      return actual.length === 0;
    case "equals":
      return actual.toLowerCase() === expected.toLowerCase();
    case "not_equals":
      return actual.toLowerCase() !== expected.toLowerCase();
    case "contains":
      return actual.toLowerCase().includes(expected.toLowerCase());
    case "starts_with":
      return actual.toLowerCase().startsWith(expected.toLowerCase());
    case "greater_than":
      return Number(actual) > Number(expected);
    case "less_than":
      return Number(actual) < Number(expected);
    default:
      return false;
  }
}

export function firstMatchingRule(
  rules: ConditionRule[] | undefined,
  variables: Record<string, unknown>,
): ConditionRule | null {
  for (const rule of rules ?? []) {
    if (ruleMatches(rule, variables)) return rule;
  }
  return null;
}

/** Reads the condition routing configured on a step. */
export function stepBranches(step: WorkflowStepSnapshot): {
  rules: ConditionRule[];
  otherwise: string | null;
} {
  const raw = step.branches;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { rules: [], otherwise: null };
  }

  const branches = raw as { rules?: unknown; else?: unknown };
  const rules = Array.isArray(branches.rules)
    ? (branches.rules.filter(
        (rule): rule is ConditionRule =>
          Boolean(rule) &&
          typeof rule === "object" &&
          typeof (rule as ConditionRule).variable === "string" &&
          typeof (rule as ConditionRule).operator === "string" &&
          typeof (rule as ConditionRule).next === "string",
      ) as ConditionRule[])
    : [];

  return {
    rules,
    otherwise:
      typeof branches.else === "string" && branches.else.trim()
        ? branches.else.trim()
        : null,
  };
}
