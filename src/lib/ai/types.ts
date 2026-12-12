/**
 * AI provider contracts.
 *
 * Every LLM call in the app goes through this interface: normal chat replies,
 * intent routing with workflow tools, the escape/cancel check and embeddings.
 * Providers must produce identical decisions for the same inputs; the prompts
 * and parsers live in `./routing` so that stays true.
 *
 * Nothing here imports a provider SDK, React or Next.js.
 */

import type {
  IntentRouteDecision,
  TopicChangeDecision,
  WorkflowHistoryEntry,
  WorkflowSnapshot,
} from "@/lib/workflows/types";

export type AiProviderName = "gemini" | "openai" | "zai";

export type AiHistoryRole = "user" | "assistant" | "admin";

export type AiHistoryMessage = {
  role: AiHistoryRole;
  content: string;
  /** Raw parts saved with the message; only used by the provider that wrote them. */
  parts?: unknown;
};

export type AiChatRequest = {
  systemInstruction: string;
  history: AiHistoryMessage[];
  /** Hard ceiling for the generated answer; providers apply it when set. */
  maxOutputTokens?: number;
};

export type AiChatReply = {
  text: string;
  /** Opaque provider parts kept so multi-turn context survives. */
  parts: unknown[];
  tokensIn: number;
  tokensOut: number;
  /** Filled by the AI service with the provider that actually answered. */
  provider?: AiProviderName;
  model?: string;
};

export type AiIntentRequest = {
  systemInstruction: string;
  history: WorkflowHistoryEntry[];
  /** The visitor's current message (used when `history` is empty). */
  message: string;
  workflows: WorkflowSnapshot[];
};

export type AiTopicCheckRequest = {
  workflowName: string;
  question: string;
  message: string;
  history: WorkflowHistoryEntry[];
};

export interface AiProvider {
  readonly name: AiProviderName;
  /** Model id used for chat and routing. */
  readonly model: string;
  chat(request: AiChatRequest): Promise<AiChatReply>;
  routeIntent(request: AiIntentRequest): Promise<IntentRouteDecision | null>;
  checkTopicChange(request: AiTopicCheckRequest): Promise<TopicChangeDecision>;
  /**
   * Cheap request used when an agency saves its own key. Throws when the key
   * (or the selected model) is rejected.
   */
  checkCredentials(): Promise<void>;
  /**
   * Embeddings deliberately do not depend on the chat provider: the vector
   * model stays fixed so existing `Chunk` vectors remain valid.
   */
  embeddings(texts: string[]): Promise<number[][]>;
}

/** Raised when a provider is selected but its API key is missing. */
export class AiConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AiConfigurationError";
  }
}

/**
 * True when a failure is worth retrying on the other provider: quota/rate
 * limits, auth, server errors, timeouts and network failures. Validation or
 * programming errors are not retried.
 */
export function isFallbackWorthy(error: unknown): boolean {
  if (error instanceof AiConfigurationError) return true;

  const status =
    error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;

  if (
    typeof status === "number" &&
    (status === 401 ||
      status === 403 ||
      status === 408 ||
      status === 409 ||
      status === 429 ||
      status >= 500)
  ) {
    return true;
  }

  if (error instanceof Error) {
    if (/timeout|timed out|aborted|abort/i.test(`${error.name} ${error.message}`)) {
      return true;
    }
    // fetch/undici network failures surface as TypeError.
    if (error instanceof TypeError) return true;
  }

  return false;
}
