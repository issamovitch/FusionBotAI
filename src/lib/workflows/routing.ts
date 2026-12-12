/**
 * Cheap, deterministic routing helpers used before any AI call.
 *
 * Everything here is pure so keyword routing, value extraction and the
 * "stop/cancel" escape can be unit tested without the network or the database.
 */

import { validateAnswer } from "@/lib/workflows/logic";
import {
  requiredFieldAsAskConfig,
  type RequiredField,
} from "@/lib/workflows/required-fields";
import type {
  WorkflowKeywordMode,
  WorkflowSnapshot,
} from "@/lib/workflows/types";

/** Lowercases and collapses punctuation so "Order #123?" and "order 123" match. */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function keywordMatches(
  message: string,
  keyword: string,
  mode: WorkflowKeywordMode,
): boolean {
  const text = normalizeForMatch(message);
  const phrase = normalizeForMatch(keyword);
  if (!text || !phrase) return false;
  if (mode === "exact") return text === phrase;
  return ` ${text} `.includes(` ${phrase} `);
}

export type KeywordMatch = {
  workflow: WorkflowSnapshot;
  keyword: string;
};

/** First keyword workflow whose list contains a match, in store order. */
export function findKeywordWorkflow(
  workflows: WorkflowSnapshot[],
  message: string,
): KeywordMatch | null {
  for (const workflow of workflows) {
    if (workflow.triggerType !== "keyword") continue;
    for (const keyword of workflow.keywords) {
      if (keywordMatches(message, keyword, workflow.keywordMode)) {
        return { workflow, keyword };
      }
    }
  }
  return null;
}

const EMAIL_PATTERN = /[^\s@]+@[^\s@]+\.[^\s@]{2,}/;
const DIGIT_RUN = /\d+(?:[._-]\d+)*/;

/**
 * Tries to read a required value straight out of the message, without AI.
 * Free-text fields are deliberately skipped: guessing a name from a sentence
 * is worse than asking. Typed fields (email, phone, number, custom regex) are
 * safe to detect.
 */
export function extractFieldFromMessage(
  field: RequiredField,
  message: string,
): string | null {
  const type = field.type ?? "text";
  if (type === "text" || type === "name") return null;

  const config = requiredFieldAsAskConfig(field);
  const accept = (candidate: string): string | null => {
    const value = candidate.trim();
    if (!value) return null;
    const validation = validateAnswer(value, config);
    return validation.ok ? validation.value : null;
  };

  if (type === "email") {
    const match = message.match(EMAIL_PATTERN);
    return match ? accept(match[0].replace(/[.,;:!?)\]]+$/, "")) : null;
  }

  if (type === "phone") {
    // Long runs of phone-ish characters; validation rejects alphabet soup.
    const match = message.match(/\+?\d[\d\s().-]{4,24}\d/);
    return match ? accept(match[0].replace(/[.,;:!?)\]]+$/, "")) : null;
  }

  // number / custom: try every token, then digit runs inside punctuation
  // (e.g. "order #12345?").
  const tokens = message
    .split(/[^\p{L}\p{N}._-]+/u)
    .map((token) => token.trim())
    .filter(Boolean);
  for (const token of tokens) {
    const value = accept(token);
    if (value) return value;
  }

  const digitRun = message.match(DIGIT_RUN);
  return digitRun ? accept(digitRun[0]) : null;
}

/** Extracts every required value it can find in the message. */
export function extractRequiredFields(
  fields: RequiredField[],
  message: string,
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const field of fields) {
    const value = extractFieldFromMessage(field, message);
    if (value) values[field.name] = value;
  }
  return values;
}

export function missingRequiredFields(
  fields: RequiredField[],
  values: Record<string, string>,
): RequiredField[] {
  return fields.filter((field) => !values[field.name]);
}

/** One question per field, in declaration order. */
export function fieldPrompt(field: RequiredField): string {
  return requiredFieldAsAskConfig(field).prompt;
}

/**
 * HTTP status carried by a Google GenAI error (`error.status` is a number on
 * SDK errors, e.g. 429 when the API quota is exhausted). 0 when unknown.
 */
export function aiErrorStatus(error: unknown): number {
  if (!error || typeof error !== "object") return 0;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : 0;
}

const CANCEL_PATTERNS: ReadonlyArray<[RegExp, string]> = [
  [/\b(stop|cancel|quit|abort)\b/i, "visitor_cancelled"],
  [/\b(never ?mind|forget it|forget about it)\b/i, "visitor_cancelled"],
  [/\bstart over|start again|restart\b/i, "visitor_restarted"],
];

/**
 * Explicit "stop/cancel" wording. Handled without any AI call so cancelling is
 * instant and free; fuzzier topic changes go through `checkTopicChange`.
 */
export function explicitCancelReason(message: string): string | null {
  const text = normalizeForMatch(message);
  if (!text || text.split(" ").length > 8) return null;
  for (const [pattern, reason] of CANCEL_PATTERNS) {
    if (pattern.test(text)) return reason;
  }
  return null;
}
