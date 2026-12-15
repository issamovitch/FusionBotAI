import type { ConditionRule } from "@/lib/flows/types";

function numeric(value: string): number | null {
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) && value.trim() !== "" ? parsed : null;
}

/**
 * Evaluates one condition rule against the current variables.
 *
 * Text comparisons ignore case; greater/less compare as numbers when both
 * sides are numeric, otherwise as text. A missing variable is an empty value.
 */
export function conditionMatches(
  rule: ConditionRule,
  values: Record<string, string>,
): boolean {
  const left = (values[rule.variable] ?? "").trim();
  const right = (
    rule.otherVariable
      ? (values[rule.otherVariable] ?? "")
      : (rule.value ?? "")
  ).trim();

  switch (rule.operator) {
    case "is_empty":
      return left.length === 0;
    case "is_not_empty":
      return left.length > 0;
    case "equals":
      return left.toLocaleLowerCase() === right.toLocaleLowerCase();
    case "not_equals":
      return left.toLocaleLowerCase() !== right.toLocaleLowerCase();
    case "contains":
      return left.toLocaleLowerCase().includes(right.toLocaleLowerCase());
    case "not_contains":
      return !left.toLocaleLowerCase().includes(right.toLocaleLowerCase());
    case "starts_with":
      return left.toLocaleLowerCase().startsWith(right.toLocaleLowerCase());
    case "ends_with":
      return left.toLocaleLowerCase().endsWith(right.toLocaleLowerCase());
    case "greater_than": {
      const a = numeric(left);
      const b = numeric(right);
      return a !== null && b !== null && a > b;
    }
    case "less_than": {
      const a = numeric(left);
      const b = numeric(right);
      return a !== null && b !== null && a < b;
    }
  }
}
