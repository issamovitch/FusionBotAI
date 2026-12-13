/**
 * Shared Flows contracts.
 *
 * Pure types only: the builder, the API and the runtime all import these, so
 * nothing here may depend on Prisma, React or Next.js.
 */

export const FLOW_TRIGGER_TYPES = [
  "none",
  "conversation_start",
  "ai",
] as const;

export type FlowTriggerType = (typeof FLOW_TRIGGER_TYPES)[number];

export const FLOW_PARAMETER_TYPES = [
  "text",
  "name",
  "email",
  "phone",
  "number",
  "date",
] as const;

export type FlowParameterType = (typeof FLOW_PARAMETER_TYPES)[number];

export const FLOW_PARAMETER_TYPE_LABELS: Record<FlowParameterType, string> = {
  text: "Text",
  name: "Name",
  email: "Email",
  phone: "Phone",
  number: "Number",
  date: "Date",
};

/**
 * One value an AI trigger needs before its flow can run.
 *
 * `key` is the stable machine name used in the tool-call arguments (never
 * shown to visitors). `name` and `description` are what the model reads when
 * asking the visitor.
 */
export type FlowTriggerParameter = {
  key: string;
  name: string;
  description: string;
  type: FlowParameterType;
  /** Variable that receives the validated value. */
  variable: string;
};

export const FLOW_STEP_TYPES = [
  "text",
  "image",
  "gif",
  "video",
  "audio",
  "file",
  "link",
  "buttons",
  "quick_replies",
  "card",
  "carousel",
  "list",
  "embed",
  "typing_delay",
  "condition",
  "ai",
  "set_variable",
  "api_request",
  "run_flow",
  "update_contact",
  "send_email",
  "handoff",
  "stripe_checkout",
] as const;

export type FlowStepType = (typeof FLOW_STEP_TYPES)[number];

export const CONDITION_OPERATORS = [
  "equals",
  "not_equals",
  "contains",
  "not_contains",
  "starts_with",
  "ends_with",
  "greater_than",
  "less_than",
  "is_empty",
  "is_not_empty",
] as const;

export type ConditionOperator = (typeof CONDITION_OPERATORS)[number];

export const CONDITION_OPERATOR_LABELS: Record<ConditionOperator, string> = {
  equals: "equals",
  not_equals: "does not equal",
  contains: "contains",
  not_contains: "does not contain",
  starts_with: "starts with",
  ends_with: "ends with",
  greater_than: "greater than",
  less_than: "less than",
  is_empty: "is empty",
  is_not_empty: "is not empty",
};

/** Operators that compare against a value or another variable. */
export function operatorNeedsOperand(operator: ConditionOperator): boolean {
  return operator !== "is_empty" && operator !== "is_not_empty";
}

/**
 * One condition branch. It compares `variable` to either the literal `value`
 * or `otherVariable`; `next` is the step key used when the rule matches.
 */
export type ConditionRule = {
  id: string;
  variable: string;
  operator: ConditionOperator;
  value?: string;
  otherVariable?: string;
  next: string;
};

/**
 * Extra outputs of a step:
 * - `else` for Condition;
 * - `success` / `error` for API request.
 * Condition rules carry their own `next`.
 */
export type FlowStepBranches = {
  else?: string | null;
  success?: string | null;
  error?: string | null;
};

export type FlowStepSnapshot = {
  key: string;
  type: FlowStepType;
  position: number;
  config: Record<string, unknown>;
  nextKey: string | null;
  branches: FlowStepBranches | null;
};

/** What a button or quick reply does when clicked. */
export type FlowButtonAction =
  | { type: "url"; url: string }
  | { type: "flow"; flowId: string };

/** Optional value a click saves before running its action. */
export type FlowClickSave =
  | { target: "variable"; variable: string; value: string }
  | { target: "contact_field"; field: string; value: string };

export type FlowButton = {
  label: string;
  action: FlowButtonAction;
  save?: FlowClickSave;
};
