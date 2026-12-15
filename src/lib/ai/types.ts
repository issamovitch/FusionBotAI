/**
 * AI provider contracts.
 *
 * Every LLM call in the app goes through this interface: normal chat replies,
 * a cheap key-validation call and embeddings.
 *
 * Nothing here imports a provider SDK, React or Next.js.
 */

export type AiProviderName = "gemini" | "openai" | "zai";

export type AiHistoryRole = "user" | "assistant" | "admin";

export type AiHistoryMessage = {
  role: AiHistoryRole;
  content: string;
};

export type AiChatRequest = {
  systemInstruction: string;
  history: AiHistoryMessage[];
  /** Hard ceiling for the generated answer; providers apply it when set. */
  maxOutputTokens?: number;
  /**
   * Optional JSON Schema the provider must follow (structured output). Used by
   * AI nodes with typed fields and allowed values.
   */
  responseSchema?: {
    name: string;
    schema: Record<string, unknown>;
  };
};

export type AiChatReply = {
  text: string;
  tokensIn: number;
  tokensOut: number;
  /** Filled by the AI service with the provider that actually answered. */
  provider?: AiProviderName;
  model?: string;
};

/** A flow trigger exposed to the model as a function tool. */
export type AiToolDefinition = {
  /** Stable internal name (the flow id). */
  name: string;
  description: string;
  parameters: Record<string, unknown>;
};

export type AiRouteRequest = {
  systemInstruction: string;
  /** Conversation, including the visitor's current message. */
  history: AiHistoryMessage[];
  tools: AiToolDefinition[];
};

export type AiRouteDecision =
  | {
      kind: "answer";
      text: string;
      tokensIn: number;
      tokensOut: number;
      provider?: AiProviderName;
      model?: string;
    }
  | {
      kind: "tool";
      /** Tool (flow) name. */
      name: string;
      arguments: Record<string, unknown>;
      tokensIn: number;
      tokensOut: number;
      provider?: AiProviderName;
      model?: string;
    };

export interface AiProvider {
  readonly name: AiProviderName;
  /** Model id used for chat. */
  readonly model: string;
  chat(request: AiChatRequest): Promise<AiChatReply>;
  /** Intent routing with flow trigger tools. */
  route(request: AiRouteRequest): Promise<AiRouteDecision | null>;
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
