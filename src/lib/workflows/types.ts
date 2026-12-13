/**
 * Shared workflow contracts.
 *
 * The engine (server) and, from phase 2 on, the widget/dashboard renderers use
 * these types. Nothing here depends on Prisma or React so it can be imported
 * from the browser, tests and API routes alike.
 */

import type {
  BlockButton,
  CardBlock,
  WorkflowBlock,
} from "@/lib/blocks/schema";
import type { RequiredField } from "@/lib/workflows/required-fields";

export type { BlockButton, CardBlock, WorkflowBlock };

export type WorkflowTrigger = "conversation_start" | "intent" | "keyword";

export type WorkflowKeywordMode = "contains" | "exact";

export type WorkflowStepType =
  | "message"
  | "ask"
  | "condition"
  | "goto"
  | "end";

export type WorkflowRunStatus =
  | "running"
  | "waiting"
  | "completed"
  | "failed"
  | "cancelled";

export type AskFieldType = "name" | "email" | "phone" | "text" | "custom";

/** Built-in contact columns an Ask step can write to. */
export type ContactFieldName = "firstName" | "lastName" | "email" | "phone";

/** Where the answer goes besides the run variable (always stored). */
export type AskSaveTarget =
  | { type: "variable" }
  | { type: "contact_field"; field: ContactFieldName }
  | { type: "attribute"; attributeId: string };

/** Save targets that write to the contact record and trigger a live refresh. */
export type ContactSaveTarget = Exclude<AskSaveTarget, { type: "variable" }>;

export type ConditionOperator =
  | "equals"
  | "not_equals"
  | "contains"
  | "starts_with"
  | "exists"
  | "not_exists"
  | "greater_than"
  | "less_than";

export type ConditionRule = {
  /** Variable name, e.g. "name" or "order_status". */
  variable: string;
  operator: ConditionOperator;
  value?: string;
  /** Step key to jump to when the rule matches. */
  next: string;
};

export type StepBranches = {
  rules?: ConditionRule[];
  /** Step key used when no rule matches. */
  else?: string;
};

// ---------------------------------------------------------------------------
// Rich output blocks: the single schema lives in `@/lib/blocks/schema`.
// ---------------------------------------------------------------------------



// ---------------------------------------------------------------------------
// Step configuration shapes (stored in WorkflowStep.config).
// ---------------------------------------------------------------------------

export type MessageStepConfig = {
  /** Optional plain text. When absent, text blocks are concatenated. */
  text?: string;
  blocks?: WorkflowBlock[];
};

export type AskStepConfig = {
  /** Variable the answer is saved to. */
  field: string;
  label?: string;
  type?: AskFieldType;
  prompt: string;
  /** Short re-ask appended after a validation error. */
  retryPrompt?: string;
  errorMessage?: string;
  /** Optional regex for `type: "custom"` (or extra validation). */
  pattern?: string;
  /**
   * Also write the answer to the contact. The run variable is always set,
   * whatever this says.
   */
  saveTo?: AskSaveTarget;
};

export type GotoStepConfig = {
  workflowId: string;
};

export type EndStepConfig = {
  /** Optional closing message. */
  text?: string;
  /** Rich blocks for the closing message. */
  blocks?: WorkflowBlock[];
  reason?: string;
};

// ---------------------------------------------------------------------------
// Runtime snapshots exchanged with the store.
// ---------------------------------------------------------------------------

export type WorkflowSnapshot = {
  id: string;
  botId: string;
  name: string;
  triggerType: WorkflowTrigger;
  /** Plain-language description used by the AI router. */
  triggerDescription: string;
  keywords: string[];
  keywordMode: WorkflowKeywordMode;
  requiredFields: RequiredField[];
  active: boolean;
};

export type WorkflowStepSnapshot = {
  key: string;
  type: WorkflowStepType;
  position: number;
  config: Record<string, unknown>;
  nextKey: string | null;
  branches: unknown;
};

export type RunSnapshot = {
  id: string;
  workflowId: string;
  botId: string;
  contactId: string;
  channel: string;
  status: WorkflowRunStatus;
  currentStepKey: string | null;
  variables: Record<string, unknown>;
  /** Required fields still to collect before the workflow starts. */
  pendingFields: RequiredField[];
};

export type CreateRunInput = {
  workflow: WorkflowSnapshot;
  botId: string;
  contactId: string;
  channel: string;
  /** Pre-filled run variables (e.g. fields extracted by the AI router). */
  variables?: Record<string, unknown>;
  /** Required fields the router could not fill from the conversation. */
  pendingFields?: RequiredField[];
};

export type RunPatch = {
  status?: WorkflowRunStatus;
  currentStepKey?: string | null;
  variables?: Record<string, unknown>;
  pendingFields?: RequiredField[];
  endReason?: string | null;
  completedAt?: Date | null;
  lastActivityAt?: Date;
};

export type RunLogInput = {
  runId: string;
  stepKey?: string | null;
  stepType?: WorkflowStepType | null;
  input?: unknown;
  output?: unknown;
  error?: string | null;
};

export interface WorkflowStore {
  findActiveRun(contactId: string): Promise<RunSnapshot | null>;
  findWorkflow(workflowId: string): Promise<WorkflowSnapshot | null>;
  findTriggerWorkflow(
    botId: string,
    trigger: WorkflowTrigger,
  ): Promise<WorkflowSnapshot | null>;
  /**
   * Every workflow the router may start for this bot: active, triggered by a
   * keyword or a natural-language intent, and with at least one saved step.
   */
  listRoutableWorkflows(botId: string): Promise<WorkflowSnapshot[]>;
  getSteps(workflowId: string): Promise<WorkflowStepSnapshot[]>;
  createRun(input: CreateRunInput): Promise<RunSnapshot>;
  updateRun(runId: string, patch: RunPatch): Promise<void>;
  log(entry: RunLogInput): Promise<void>;
  /**
   * Writes an Ask answer to the contact row or one of its custom attributes.
   * Returns false when the target no longer exists (attribute deleted, contact
   * removed, …); the workflow itself keeps running.
   */
  saveContactAnswer(
    contactId: string,
    target: ContactSaveTarget,
    value: string,
  ): Promise<boolean>;
}

/** One message the bot should send for this turn. */
export type OutboundMessage = {
  stepKey: string;
  kind: "message" | "ask" | "error" | "end";
  text: string;
  blocks: WorkflowBlock[];
};

export type EngineResult = {
  runId: string;
  workflowId: string;
  workflowName: string;
  status: WorkflowRunStatus;
  messages: OutboundMessage[];
  /** True when an Ask wrote to the contact; callers should refresh it live. */
  contactUpdated?: boolean;
};

// ---------------------------------------------------------------------------
// AI routing (phase 3).
// ---------------------------------------------------------------------------

export type WorkflowHistoryEntry = {
  role: "user" | "assistant" | "admin";
  content: string;
};

/** What the AI router decided after reading the conversation. */
export type IntentRouteDecision =
  | {
      kind: "answer";
      text: string;
      /** Raw Gemini parts, kept so thought signatures survive. */
      parts?: unknown[];
      tokensIn?: number;
      tokensOut?: number;
      /** Provider/model that produced the answer (filled by the AI service). */
      provider?: "gemini" | "openai" | "zai";
      model?: string;
    }
  | {
      kind: "workflow";
      workflowId: string;
      /** One short sentence explaining the choice (stored in RunLog). */
      reason?: string;
      /** Values Gemini found in the conversation, already strings. */
      fields: Record<string, string>;
      /** Usage of the routing call, shown in the test-chat "Why" panel. */
      tokensIn?: number;
      tokensOut?: number;
      provider?: "gemini" | "openai" | "zai";
      model?: string;
    };

export type IntentResolutionInput = {
  botId: string;
  contactId: string;
  message: string;
  history: WorkflowHistoryEntry[];
  systemInstruction: string;
  workflows: WorkflowSnapshot[];
};

export type TopicChangeResolutionInput = {
  workflowName: string;
  question: string;
  message: string;
  history: WorkflowHistoryEntry[];
};

export type TopicChangeDecision = {
  cancel: boolean;
  reason?: string;
};

/**
 * AI hooks injected into the engine. Tests replace them with simple fakes, so
 * the routing logic stays deterministic and never needs a real API key.
 */
export type WorkflowTurnDeps = {
  resolveIntent?: (
    input: IntentResolutionInput,
  ) => Promise<IntentRouteDecision | null>;
  checkTopicChange?: (
    input: TopicChangeResolutionInput,
  ) => Promise<TopicChangeDecision | null>;
};

/** A normal answer produced while routing, instead of a workflow. */
export type EngineAnswer = {
  text: string;
  parts?: unknown[];
  tokensIn: number;
  tokensOut: number;
  /** Provider/model that answered, shown next to the message. */
  provider?: "gemini" | "openai" | "zai";
  model?: string;
};

/**
 * Result of one visitor message:
 * - `none`: no workflow involved, answer with the knowledge base as usual;
 * - `workflow`: the engine produced replies;
 * - `answer`: the router answered the message itself (no workflow matched);
 * - `unavailable`: the AI router hit its quota/rate limit, so calling the
 *   model again for the fallback answer would only fail again.
 */
export type WorkflowTurnOutcome =
  | { type: "none" }
  | { type: "workflow"; result: EngineResult }
  | { type: "answer"; answer: EngineAnswer }
  | { type: "unavailable"; reason: "quota" };
