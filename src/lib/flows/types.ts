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
  equals: "= equals",
  not_equals: "≠ does not equal",
  contains: "⊃ contains",
  not_contains: "⊅ does not contain",
  starts_with: "^ starts with",
  ends_with: "$ ends with",
  greater_than: "> greater than",
  less_than: "< less than",
  is_empty: "∅ is empty",
  is_not_empty: "≠∅ is not empty",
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
  /** Condition rules; each rule carries its own target. */
  rules?: ConditionRule[];
};

export type FlowStepSnapshot = {
  key: string;
  type: FlowStepType;
  position: number;
  /** Canvas coordinates. */
  x: number;
  y: number;
  config: Record<string, unknown>;
  nextKey: string | null;
  branches: FlowStepBranches | null;
};

export type FlowTriggerSettings = {
  triggerType: FlowTriggerType;
  triggerName: string;
  triggerDescription: string;
  triggerParameters: FlowTriggerParameter[];
};

/** Flow settings are only the name and the on/off switch. */
export type FlowSettings = {
  name: string;
  active: boolean;
};

export type FlowSaveInput = FlowSettings &
  FlowTriggerSettings & {
    /** Node the Start node connects to. Null only while the flow is empty. */
    entryKey: string | null;
    /** Canvas coordinates of the Start (trigger) node. */
    startX: number;
    startY: number;
    steps: FlowStepSnapshot[];
  };

export type FlowSummary = {
  id: string;
  name: string;
  active: boolean;
  triggerType: FlowTriggerType;
  triggerName: string;
  triggerDescription: string;
  stepCount: number;
  updatedAt: string;
  /** True when the flow has a draft that differs from live. */
  hasDraft: boolean;
};

export type FlowDetail = FlowSaveInput & {
  id: string;
  botId: string;
  updatedAt: string;
};

export type FlowOption = {
  id: string;
  name: string;
  /** Inactive targets are allowed but the builder warns about them. */
  active: boolean;
};

/** Prefix for Condition branch targets that run another flow. */
export const FLOW_TARGET_PREFIX = "flow:";

export function flowTargetValue(flowId: string): string {
  return `${FLOW_TARGET_PREFIX}${flowId}`;
}

export function flowTargetId(
  target: string | null | undefined,
): string | null {
  if (!target || !target.startsWith(FLOW_TARGET_PREFIX)) return null;
  const id = target.slice(FLOW_TARGET_PREFIX.length).trim();
  return id || null;
}

/** Another flow with an AI trigger (unique names + the 30-trigger cap). */
export type FlowTriggerPeer = {
  id: string;
  name: string;
  triggerName: string;
};

/** A flow that also starts on a first message (only one may be active). */
export type FlowNamePeer = {
  id: string;
  name: string;
};

/** Variable catalogue needed by the flow builder variable pickers. */
export type FlowBuilderVariables = {
  attributes: Array<{ key: string; name: string }>;
  botVariables: Array<{ key: string; name: string }>;
  flowVariableKeys: string[];
};

/** Everything the builder needs to load and validate one flow. */
export type FlowDetailContext = {
  flow: FlowDetail;
  /** Other AI-triggered flows of this bot. */
  peers: FlowTriggerPeer[];
  /** Other active conversation-start flows. */
  conversationStartPeers: FlowNamePeer[];
  /** Every flow of the bot (button / Run flow targets). */
  flows: FlowOption[];
  maxTriggers: number;
  /** True when the builder's draft differs from the live flow. */
  hasUnpublishedChanges: boolean;
  /** Last draft autosave time, or null when draft equals live. */
  draftSavedAt: string | null;
};

export type FlowValidationContext = {
  /** Other AI-triggered flows of this bot. */
  peers: FlowTriggerPeer[];
  /** Other active conversation-start flows. */
  conversationStartPeers: FlowNamePeer[];
  /** Every flow of the bot (button / Run flow targets). */
  flows: FlowOption[];
  maxTriggers: number;
};

/** One Save validation problem, attached to a node or a panel. */
export type FlowIssue = {
  stepKey: string | null;
  /** `trigger` and `entry` belong to the Start node; `flow` to settings. */
  scope?: "trigger" | "entry" | "flow";
  message: string;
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
