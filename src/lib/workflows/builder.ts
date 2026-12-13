/**
 * Visual builder contracts shared by the API and the Flows page.
 *
 * Nothing here touches Prisma or React: the same types and validators run in
 * the browser (live validation, node badges, trigger conflicts) and on the
 * server (save).
 */

import { parseBlocks } from "@/lib/blocks/schema";
import {
  requiredFieldSchema,
  type RequiredField,
} from "@/lib/workflows/required-fields";
import type {
  ConditionOperator,
  ConditionRule,
  StepBranches,
  WorkflowKeywordMode,
  WorkflowStepType,
  WorkflowTrigger,
} from "@/lib/workflows/types";

export type DraftStep = {
  key: string;
  type: WorkflowStepType;
  /** 0-based order; index 0 is the step the engine runs first. */
  position: number;
  /** Canvas coordinates. */
  x: number;
  y: number;
  config: Record<string, unknown>;
  nextKey: string | null;
  branches: StepBranches | null;
};

export type WorkflowSummary = {
  id: string;
  name: string;
  triggerType: WorkflowTrigger;
  triggerDescription: string;
  keywords: string[];
  keywordMode: WorkflowKeywordMode;
  active: boolean;
  stepCount: number;
  updatedAt: string;
  /** Workflow ids this flow jumps to (used to detect goto loops). */
  gotoTargets: string[];
  /** Trigger clashes with other live workflows, one human sentence each. */
  conflicts: string[];
};

export type WorkflowDetail = WorkflowSummary & {
  botId: string;
  triggerDescription: string;
  keywords: string[];
  keywordMode: WorkflowKeywordMode;
  requiredFields: RequiredField[];
  steps: DraftStep[];
};

/** Another workflow of the same bot, for "go to workflow" and loop checks. */
export type WorkflowSibling = {
  id: string;
  name: string;
};

export type BuilderAttribute = {
  id: string;
  name: string;
  key: string;
  type: string;
};

export type WorkflowSettings = {
  name: string;
  active: boolean;
  triggerType: WorkflowTrigger;
  triggerDescription: string;
  keywords: string[];
  keywordMode: WorkflowKeywordMode;
  requiredFields: RequiredField[];
};

// ---------------------------------------------------------------------------
// Labels and summaries (sidebar, node cards, inspector header)
// ---------------------------------------------------------------------------

export const STEP_TYPE_META: Record<
  WorkflowStepType,
  { label: string; hint: string; chip: string }
> = {
  message: {
    label: "Message",
    hint: "Send text, cards, buttons, media…",
    chip: "bg-sky-100 text-sky-700 ring-sky-200",
  },
  ask: {
    label: "Ask",
    hint: "Ask a question and validate the answer",
    chip: "bg-amber-100 text-amber-700 ring-amber-200",
  },
  condition: {
    label: "Condition",
    hint: "Branch on a variable",
    chip: "bg-violet-100 text-violet-700 ring-violet-200",
  },
  goto: {
    label: "Go to workflow",
    hint: "Continue in another flow",
    chip: "bg-teal-100 text-teal-700 ring-teal-200",
  },
  end: {
    label: "End",
    hint: "Finish the conversation",
    chip: "bg-zinc-200 text-zinc-700 ring-zinc-300",
  },
};

export const TRIGGER_LABELS: Record<WorkflowTrigger, string> = {
  conversation_start: "Conversation start",
  intent: "AI intent",
  keyword: "Keyword",
};

/** Node id of the virtual Start node. It never collides with a step key. */
export const START_NODE_ID = "__start__";

/** One-line trigger label for the flows list and the Start node. */
export function triggerSummary(input: {
  triggerType: WorkflowTrigger;
  triggerDescription?: string;
  keywords?: string[];
}): string {
  if (input.triggerType === "conversation_start") return "Conversation start";

  if (input.triggerType === "keyword") {
    const keywords = input.keywords ?? [];
    if (keywords.length === 0) return "Keyword · none yet";
    const shown = keywords.slice(0, 2).join(", ");
    const extra = keywords.length > 2 ? ` +${keywords.length - 2}` : "";
    return `Keyword · ${shown}${extra}`;
  }

  const description = (input.triggerDescription ?? "").trim();
  return description ? `AI intent · “${clip(description, 44)}”` : "AI intent · not set";
}

// ---------------------------------------------------------------------------
// Trigger conflicts
// ---------------------------------------------------------------------------

/**
 * The trigger fields the runtime reads live from the Workflow row, so two
 * active saved flows compete for the same message.
 */
export type TriggerPeer = {
  id: string;
  name: string;
  active: boolean;
  triggerType: WorkflowTrigger;
  triggerDescription: string;
  keywords: string[];
  keywordMode: WorkflowKeywordMode;
};

const STOPWORDS = new Set([
  "the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "with", "is",
  "are", "was", "were", "be", "been", "i", "you", "they", "he", "she", "it",
  "we", "my", "your", "our", "their", "me", "us", "them", "this", "that",
  "these", "those", "want", "wants", "would", "like", "when", "about", "any",
  "some", "can", "could", "should", "will", "please", "hi", "hello", "its",
  "as", "at", "by", "from", "into", "than", "then", "there", "here", "if",
  "so", "do", "does", "did", "have", "has", "had", "not", "but", "also",
  "just", "very", "more", "most", "one", "two", "asks", "ask", "visitor",
]);

/** Lowercased, stopword-free words, used to compare intent descriptions. */
export function intentTokens(value: string): string[] {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((token) => token.length > 1 && !STOPWORDS.has(token));
}

/** 0 = unrelated, 1 = identical. Jaccard over meaningful words. */
export function intentSimilarity(left: string, right: string): number {
  const a = new Set(intentTokens(left));
  const b = new Set(intentTokens(right));
  if (a.size < 3 || b.size < 3) return 0;

  let shared = 0;
  for (const token of a) if (b.has(token)) shared += 1;
  const union = a.size + b.size - shared;
  return union === 0 ? 0 : shared / union;
}

const INTENT_SIMILARITY_THRESHOLD = 0.55;

function normalizeKeyword(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, " ");
}

function sharedKeyword(left: string[], right: string[]): string | null {
  const rightSet = new Set(right.map(normalizeKeyword).filter(Boolean));
  for (const keyword of left) {
    const normalized = normalizeKeyword(keyword);
    if (normalized && rightSet.has(normalized)) return normalized;
  }
  return null;
}

/**
 * Pairs of live workflows that would compete for the same message: the same
 * keyword, two conversation-start flows, or nearly identical AI intents.
 * Returns one warning per flow, naming the other one.
 */
export function triggerConflicts(peers: TriggerPeer[]): Map<string, string[]> {
  const live = peers.filter((peer) => peer.active);
  const conflicts = new Map<string, string[]>();

  const add = (id: string, message: string) => {
    const list = conflicts.get(id) ?? [];
    if (list.includes(message)) return;
    list.push(message);
    conflicts.set(id, list);
  };

  for (let i = 0; i < live.length; i += 1) {
    for (let j = i + 1; j < live.length; j += 1) {
      const first = live[i];
      const second = live[j];

      if (first.triggerType === "keyword" && second.triggerType === "keyword") {
        const keyword = sharedKeyword(first.keywords, second.keywords);
        if (keyword) {
          add(
            first.id,
            `Keyword “${keyword}” is also used by “${second.name}”. The first flow wins, so replies get unpredictable.`,
          );
          add(
            second.id,
            `Keyword “${keyword}” is also used by “${first.name}”. The first flow wins, so replies get unpredictable.`,
          );
        }
      }

      if (
        first.triggerType === "conversation_start" &&
        second.triggerType === "conversation_start"
      ) {
        add(
          first.id,
          `“${second.name}” also starts every conversation. Only one active workflow can do that.`,
        );
        add(
          second.id,
          `“${first.name}” also starts every conversation. Only one active workflow can do that.`,
        );
      }

      if (
        first.triggerType === "intent" &&
        second.triggerType === "intent" &&
        intentSimilarity(first.triggerDescription, second.triggerDescription) >=
          INTENT_SIMILARITY_THRESHOLD
      ) {
        add(
          first.id,
          `The AI intent is very similar to “${second.name}”. The AI may start the wrong flow.`,
        );
        add(
          second.id,
          `The AI intent is very similar to “${first.name}”. The AI may start the wrong flow.`,
        );
      }
    }
  }

  return conflicts;
}

export const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  equals: "equals",
  not_equals: "does not equal",
  contains: "contains",
  starts_with: "starts with",
  exists: "exists",
  not_exists: "is empty",
  greater_than: "greater than",
  less_than: "less than",
};

export const OPERATORS = [
  "equals",
  "not_equals",
  "contains",
  "starts_with",
  "exists",
  "not_exists",
  "greater_than",
  "less_than",
] as const satisfies readonly ConditionOperator[];

export function operatorNeedsValue(operator: ConditionOperator): boolean {
  return operator !== "exists" && operator !== "not_exists";
}

export function stepLabel(step: DraftStep): string {
  if (step.type === "ask") {
    const field = String(step.config.field ?? "").trim();
    return field ? `Ask: ${field}` : "Ask";
  }
  return STEP_TYPE_META[step.type].label;
}

function clip(value: string, max = 90): string {
  const clean = value.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

export function stepSummary(
  step: DraftStep,
  siblings: WorkflowSibling[] = [],
): string {
  if (step.type === "message") {
    const text = String(step.config.text ?? "").trim();
    if (text) return clip(text);
    const blocks = parseBlocks(step.config.blocks);
    const textBlock = blocks.find((block) => block.type === "text");
    if (textBlock && textBlock.type === "text") return clip(textBlock.text);
    if (blocks.length > 0) {
      return `${blocks.length} block${blocks.length === 1 ? "" : "s"}`;
    }
    return "No content yet";
  }

  if (step.type === "ask") {
    const prompt = String(step.config.prompt ?? "").trim();
    return prompt ? clip(prompt) : "No question yet";
  }

  if (step.type === "condition") {
    const count = step.branches?.rules?.length ?? 0;
    if (count === 0) return "No branches yet";
    return `${count} branch${count === 1 ? "" : "es"} + else`;
  }

  if (step.type === "goto") {
    const id = String(step.config.workflowId ?? "");
    const target = siblings.find((entry) => entry.id === id);
    return target ? `→ ${target.name}` : "No workflow selected";
  }

  const text = String(step.config.text ?? "").trim();
  return text ? clip(text) : "Ends the conversation";
}

/** Variables a step can reference, in the order they become available. */
export function availableVariables(steps: DraftStep[]): string[] {
  const keys: string[] = [];
  const push = (value: string) => {
    const name = value.trim();
    if (!name || keys.includes(name)) return;
    keys.push(name);
  };

  const ordered = [...steps].sort((a, b) => a.position - b.position);

  for (const step of ordered) {
    if (step.type !== "ask") continue;
    const field = String(step.config.field ?? "").trim();
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(field)) push(field);
  }

  return keys;
}

// ---------------------------------------------------------------------------
// Editing helpers shared by the inspector and the canvas
// ---------------------------------------------------------------------------

export function emptyConfig(type: WorkflowStepType, index: number): Record<string, unknown> {
  if (type === "ask") {
    return {
      field: `answer_${index}`,
      type: "text",
      prompt: "",
      retryPrompt: "",
      errorMessage: "",
      saveTo: { type: "variable" },
    };
  }
  if (type === "condition") {
    return {};
  }
  if (type === "end") {
    return { text: "" };
  }
  if (type === "goto") {
    return { workflowId: "" };
  }
  return { text: "", blocks: [] };
}

export function emptyBranches(): StepBranches {
  return { rules: [], else: undefined };
}

/** Drops references to steps that no longer exist. */
export function pruneReferences(
  steps: DraftStep[],
  removedKey: string,
): DraftStep[] {
  return steps.map((step) => {
    if (step.key === removedKey) return step;

    const rules = step.branches?.rules?.filter((rule) => rule.next !== removedKey);
    const branches: StepBranches | null = step.branches
      ? {
          ...step.branches,
          ...(rules ? { rules } : {}),
          else:
            step.branches.else === removedKey ? undefined : step.branches.else,
        }
      : null;

    return {
      ...step,
      nextKey: step.nextKey === removedKey ? null : step.nextKey,
      branches,
    };
  });
}

/** Renumbers `position` so index order matches the engine's run order. */
export function reindexSteps(steps: DraftStep[]): DraftStep[] {
  return steps.map((step, index) => ({ ...step, position: index }));
}

/** Duplicates a step config without sharing mutable arrays/objects. */
export function cloneConfig(config: Record<string, unknown>): Record<string, unknown> {
  return JSON.parse(JSON.stringify(config)) as Record<string, unknown>;
}

// ---------------------------------------------------------------------------
// Save validation
// ---------------------------------------------------------------------------

export type WorkflowIssue = {
  /** Step the badge belongs to; null for workflow-level problems. */
  stepKey: string | null;
  message: string;
  /** Workflow-level area: `trigger` issues belong to the Start node. */
  scope?: "trigger";
  /** A trigger clash with another live workflow rather than missing config. */
  kind?: "conflict";
};

export type ValidationWorkflow = TriggerPeer & {
  /** Workflow ids this one jumps to, for loop detection. */
  gotoTargets: string[];
};

const IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

function compile(pattern: string): boolean {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
}

function readRules(step: DraftStep): ConditionRule[] {
  const rules = step.branches?.rules;
  return Array.isArray(rules) ? rules : [];
}

/**
 * The single source of truth for "can this flow be saved?".
 *
 * Saving is live immediately, so the same checks run in the browser (node
 * badges) and on the server (before writing). Errors are attached to the step
 * that must change.
 */
export function validateDraft({
  steps,
  settings,
  workflows,
  attributes = [],
  currentWorkflowId,
}: {
  steps: DraftStep[];
  settings: WorkflowSettings;
  workflows: ValidationWorkflow[];
  attributes?: BuilderAttribute[];
  currentWorkflowId: string;
}): WorkflowIssue[] {
  const issues: WorkflowIssue[] = [];
  const byKey = new Map<string, DraftStep>();

  if (steps.length === 0) {
    issues.push({ stepKey: null, message: "Add at least one step before saving." });
    return issues;
  }

  for (const step of steps) {
    if (byKey.has(step.key)) {
      issues.push({ stepKey: step.key, message: "Two steps share the same key." });
    }
    byKey.set(step.key, step);
  }

  const entry = steps[0];
  const attributeIds = new Set(attributes.map((attribute) => attribute.id));

  // --- per-step configuration ------------------------------------------------
  for (const step of steps) {
    const config = step.config;

    if (step.type === "message") {
      const text = String(config.text ?? "").trim();
      const rawBlocks = Array.isArray(config.blocks) ? config.blocks : [];
      const parsedBlocks = parseBlocks(rawBlocks);
      if (!text && rawBlocks.length === 0) {
        issues.push({
          stepKey: step.key,
          message: "This message has no content. Add a text or a block.",
        });
      } else if (parsedBlocks.length < rawBlocks.length) {
        issues.push({
          stepKey: step.key,
          message: "One of the message blocks is incomplete or invalid.",
        });
      }
    }

    if (step.type === "ask") {
      const field = String(config.field ?? "").trim();
      const prompt = String(config.prompt ?? "").trim();
      const type = String(config.type ?? "text");
      const pattern = String(config.pattern ?? "").trim();

      if (!field) {
        issues.push({
          stepKey: step.key,
          message: "Give the answer a variable name.",
        });
      } else if (!IDENTIFIER.test(field)) {
        issues.push({
          stepKey: step.key,
          message:
            "Variable names must start with a letter and use letters, digits or underscores.",
        });
      }

      if (!prompt) {
        issues.push({ stepKey: step.key, message: "Write the question to ask." });
      }

      if (pattern && !compile(pattern)) {
        issues.push({
          stepKey: step.key,
          message: "The validation pattern is not a valid regular expression.",
        });
      }

      if (type === "custom" && !pattern) {
        issues.push({
          stepKey: step.key,
          message: "A custom-regex answer needs a pattern.",
        });
      }

      const saveTo = config.saveTo;
      if (
        saveTo &&
        typeof saveTo === "object" &&
        (saveTo as { type?: unknown }).type === "attribute"
      ) {
        const attributeId = String(
          (saveTo as { attributeId?: unknown }).attributeId ?? "",
        );
        if (attributeId && attributes.length > 0 && !attributeIds.has(attributeId)) {
          issues.push({
            stepKey: step.key,
            message: "The selected custom attribute no longer exists.",
          });
        }
      }
    }

    if (step.type === "condition") {
      const rules = readRules(step);
      const otherwise = step.branches?.else;

      if (rules.length === 0) {
        issues.push({
          stepKey: step.key,
          message: "Add at least one branch to this condition.",
        });
      }

      rules.forEach((rule, index) => {
        if (!String(rule.variable ?? "").trim()) {
          issues.push({
            stepKey: step.key,
            message: `Branch ${index + 1}: choose a variable.`,
          });
        }
        if (!String(rule.next ?? "").trim()) {
          issues.push({
            stepKey: step.key,
            message: `Branch ${index + 1}: connect it to a step.`,
          });
        }
      });

      if (!otherwise) {
        issues.push({
          stepKey: step.key,
          message: "Connect the “else” branch so the flow has a fallback.",
        });
      }
    }

    if (step.type === "goto") {
      const targetId = String(config.workflowId ?? "").trim();
      if (!targetId) {
        issues.push({ stepKey: step.key, message: "Choose a workflow to go to." });
      } else if (targetId === currentWorkflowId) {
        issues.push({
          stepKey: step.key,
          message: "A workflow cannot go to itself.",
        });
      } else {
        const target = workflows.find((entry) => entry.id === targetId);
        if (!target) {
          issues.push({
            stepKey: step.key,
            message: "The target workflow no longer exists.",
          });
        }
      }
    }
  }

  // --- connections -----------------------------------------------------------
  for (const step of steps) {
    if (step.type === "goto" || step.type === "end") continue;

    if (step.type === "condition") {
      for (const rule of readRules(step)) {
        if (rule.next && !byKey.has(rule.next)) {
          issues.push({
            stepKey: step.key,
            message: "A branch points to a step that no longer exists.",
          });
        }
      }
      if (step.branches?.else && !byKey.has(step.branches.else)) {
        issues.push({
          stepKey: step.key,
          message: "The “else” branch points to a deleted step.",
        });
      }
    } else if (step.nextKey) {
      if (!byKey.has(step.nextKey)) {
        issues.push({
          stepKey: step.key,
          message: "This step points to a step that no longer exists.",
        });
      }
    } else {
      issues.push({
        stepKey: step.key,
        message: "Dead end: connect this step to what happens next.",
      });
    }
  }

  // --- reachability ----------------------------------------------------------
  const reachable = new Set<string>();
  const queue: string[] = [entry.key];
  while (queue.length > 0) {
    const key = queue.shift() as string;
    if (reachable.has(key)) continue;
    reachable.add(key);

    const step = byKey.get(key);
    if (!step) continue;
    const targets: string[] = [];
    if (step.nextKey) targets.push(step.nextKey);
    for (const rule of readRules(step)) {
      if (rule.next) targets.push(rule.next);
    }
    if (step.branches?.else) targets.push(step.branches.else);
    for (const target of targets) {
      if (!reachable.has(target)) queue.push(target);
    }
  }

  for (const step of steps) {
    if (!reachable.has(step.key)) {
      issues.push({
        stepKey: step.key,
        message: "This step is unreachable from the starting step.",
      });
    }
  }

  // --- goto loops ------------------------------------------------------------
  const gotoGraph = new Map<string, string[]>();
  for (const workflow of workflows) {
    gotoGraph.set(workflow.id, workflow.gotoTargets);
  }
  gotoGraph.set(currentWorkflowId, [
    ...(gotoGraph.get(currentWorkflowId) ?? []),
    ...steps
      .filter((step) => step.type === "goto")
      .map((step) => String(step.config.workflowId ?? "").trim())
      .filter(Boolean),
  ]);

  // Any cycle reachable from this workflow would make a run hop forever, so
  // the check follows the whole reachable go-to graph, not just this flow.
  const visiting = new Set<string>();
  const visited = new Set<string>();

  function gotoCycle(id: string): boolean {
    if (visiting.has(id)) return true;
    if (visited.has(id)) return false;

    visiting.add(id);
    for (const target of gotoGraph.get(id) ?? []) {
      if (!gotoGraph.has(target)) continue;
      if (gotoCycle(target)) return true;
    }
    visiting.delete(id);
    visited.add(id);
    return false;
  }

  if (gotoCycle(currentWorkflowId)) {
    for (const step of steps) {
      if (step.type !== "goto") continue;
      if (!String(step.config.workflowId ?? "").trim()) continue;
      issues.push({
        stepKey: step.key,
        message: "This go-to link creates a loop between workflows.",
      });
    }
  }

  // --- trigger configuration ------------------------------------------------
  if (settings.triggerType === "intent") {
    if (!settings.triggerDescription.trim()) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: "Describe when the AI should start this flow.",
      });
    } else if (settings.triggerDescription.trim().length < 15) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message:
          "The intent description is very short. Describe the situation in a full sentence.",
      });
    }
  }

  if (settings.triggerType === "keyword" && settings.keywords.length === 0) {
    issues.push({
      stepKey: null,
      scope: "trigger",
      message: "Add at least one keyword for this keyword trigger.",
    });
  }

  // The trigger fields are read live from the Workflow row, so two active
  // saved flows can compete for the same message. Treat this flow as live when
  // it is active: saving is exactly what makes it compete.
  const peers: TriggerPeer[] = workflows.map((workflow) => ({
    id: workflow.id,
    name: workflow.id === currentWorkflowId ? settings.name : workflow.name,
    active: workflow.active,
    triggerType: workflow.triggerType,
    triggerDescription: workflow.triggerDescription,
    keywords: workflow.keywords,
    keywordMode: workflow.keywordMode,
  }));

  const self = peers.find((peer) => peer.id === currentWorkflowId);
  if (self) {
    self.active = settings.active;
    self.triggerType = settings.triggerType;
    self.triggerDescription = settings.triggerDescription;
    self.keywords = settings.keywords;
    self.keywordMode = settings.keywordMode;
  } else {
    peers.push({
      id: currentWorkflowId,
      name: settings.name,
      active: settings.active,
      triggerType: settings.triggerType,
      triggerDescription: settings.triggerDescription,
      keywords: settings.keywords,
      keywordMode: settings.keywordMode,
    });
  }

  for (const message of triggerConflicts(peers).get(currentWorkflowId) ?? []) {
    issues.push({
      stepKey: null,
      scope: "trigger",
      kind: "conflict",
      message,
    });
  }

  // --- required fields -------------------------------------------------------
  const names = new Set<string>();
  for (const field of settings.requiredFields) {
    const parsed = requiredFieldSchema.safeParse(field);
    if (!parsed.success) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: "A required field is incomplete.",
      });
      continue;
    }
    if (names.has(parsed.data.name)) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: `Required field “${parsed.data.name}” is defined twice.`,
      });
    }
    names.add(parsed.data.name);

    if (parsed.data.pattern && !compile(parsed.data.pattern)) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: `Required field “${parsed.data.name}” has an invalid regex.`,
      });
    }
    if (
      parsed.data.saveTo?.type === "attribute" &&
      attributes.length > 0 &&
      !attributeIds.has(parsed.data.saveTo.attributeId)
    ) {
      issues.push({
        stepKey: null,
        scope: "trigger",
        message: `Required field “${parsed.data.name}” saves to a deleted attribute.`,
      });
    }
  }

  if (!settings.name.trim()) {
    issues.push({ stepKey: null, message: "The workflow needs a name." });
  }

  return issues;
}

/** Groups issues per step for node badges (workflow-level ones are separate). */
export function issuesByStep(issues: WorkflowIssue[]): {
  byStep: Map<string, string[]>;
  general: string[];
  trigger: string[];
} {
  const byStep = new Map<string, string[]>();
  const general: string[] = [];
  const trigger: string[] = [];

  for (const issue of issues) {
    if (!issue.stepKey) {
      if (issue.scope === "trigger") trigger.push(issue.message);
      else general.push(issue.message);
      continue;
    }
    const list = byStep.get(issue.stepKey) ?? [];
    list.push(issue.message);
    byStep.set(issue.stepKey, list);
  }

  return { byStep, general, trigger };
}

// ---------------------------------------------------------------------------
// Auto layout
// ---------------------------------------------------------------------------

const COLUMN_WIDTH = 320;
const ROW_HEIGHT = 170;

/**
 * Left-to-right layout by graph depth. Unreachable steps are parked in an
 * extra column so they stay visible until they are connected or deleted.
 */
export function autoLayout(steps: DraftStep[]): Record<string, { x: number; y: number }> {
  if (steps.length === 0) return {};

  const byKey = new Map(steps.map((step) => [step.key, step]));
  const depth = new Map<string, number>();
  const queue: string[] = steps[0] ? [steps[0].key] : [];
  depth.set(queue[0], 0);

  while (queue.length > 0) {
    const key = queue.shift() as string;
    const step = byKey.get(key);
    if (!step) continue;

    const current = depth.get(key) ?? 0;
    const targets: string[] = [];
    if (step.nextKey) targets.push(step.nextKey);
    for (const rule of readRules(step)) {
      if (rule.next) targets.push(rule.next);
    }
    if (step.branches?.else) targets.push(step.branches.else);

    for (const target of targets) {
      if (!byKey.has(target)) continue;
      if (depth.has(target)) continue;
      depth.set(target, current + 1);
      queue.push(target);
    }
  }

  const unreachable = steps.filter((step) => !depth.has(step.key));
  const maxDepth = Math.max(0, ...Array.from(depth.values()));

  for (const step of unreachable) {
    depth.set(step.key, maxDepth + 1);
  }

  const rows = new Map<number, number>();
  const positions: Record<string, { x: number; y: number }> = {};

  for (const step of steps) {
    const column = depth.get(step.key) ?? 0;
    const row = rows.get(column) ?? 0;
    rows.set(column, row + 1);
    positions[step.key] = {
      x: column * COLUMN_WIDTH,
      y: row * ROW_HEIGHT,
    };
  }

  return positions;
}
