/**
 * Provider orchestration: tries the configured provider and, on quota,
 * timeout, auth or server failures, retries once with the other provider.
 *
 * The service is provider-agnostic so it can be unit tested with fakes.
 */

import type {
  IntentRouteDecision,
  TopicChangeDecision,
} from "@/lib/workflows/types";
import {
  isFallbackWorthy,
  type AiChatReply,
  type AiChatRequest,
  type AiIntentRequest,
  type AiProvider,
  type AiProviderName,
  type AiTopicCheckRequest,
} from "@/lib/ai/types";

export type AiOperation =
  | "chat"
  | "routeIntent"
  | "checkTopicChange"
  | "embeddings";

export type AiProviderFailure = {
  provider: AiProviderName;
  operation: AiOperation;
  error: unknown;
};

export type AiService = {
  readonly providers: readonly AiProvider[];
  chat(request: AiChatRequest): Promise<AiChatReply>;
  routeIntent(request: AiIntentRequest): Promise<IntentRouteDecision | null>;
  checkTopicChange(request: AiTopicCheckRequest): Promise<TopicChangeDecision>;
  embeddings(texts: string[]): Promise<number[][]>;
};

function errorStatus(error: unknown): number | null {
  if (!error || typeof error !== "object" || !("status" in error)) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function snippet(value: string, max = 300): string {
  const oneLine = value
    .replace(/\s+/g, " ")
    .trim()
    // Never leak API keys that an SDK echoed back in an auth error.
    .replace(/sk-[A-Za-z0-9_*-]{4,}/g, "sk-***")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "AIza***");
  return oneLine.length > max ? `${oneLine.slice(0, max)}…` : oneLine;
}

export function logProviderFailure({
  provider,
  operation,
  error,
}: AiProviderFailure): void {
  const status = errorStatus(error);
  const message = error instanceof Error ? error.message : String(error);
  console.warn(
    `[ai] ${provider} ${operation} failed${
      status === null ? "" : ` (${status})`
    }: ${snippet(message)}`,
  );
}

export function createAiService({
  providers,
  onProviderError,
}: {
  providers: AiProvider[];
  onProviderError?: (failure: AiProviderFailure) => void;
}): AiService {
  if (providers.length === 0) {
    throw new Error("No AI provider is configured.");
  }

  const log = onProviderError ?? logProviderFailure;

  async function run<T>(
    operation: AiOperation,
    task: (provider: AiProvider) => Promise<T>,
  ): Promise<{ value: T; provider: AiProvider }> {
    let firstError: unknown;

    for (let index = 0; index < providers.length; index += 1) {
      const provider = providers[index];

      try {
        return { value: await task(provider), provider };
      } catch (error) {
        if (index === 0) firstError = error;
        log({ provider: provider.name, operation, error });

        const isLast = index === providers.length - 1;
        if (isLast || !isFallbackWorthy(error)) break;
      }
    }

    // Surface the primary failure (e.g. the 429) rather than the last error.
    throw firstError;
  }

  return {
    providers,

    async chat(request) {
      const { value, provider } = await run("chat", (entry) =>
        entry.chat(request),
      );
      return { ...value, provider: provider.name, model: provider.model };
    },

    async routeIntent(request) {
      const { value, provider } = await run("routeIntent", (entry) =>
        entry.routeIntent(request),
      );
      if (!value) return value;
      // The routing call answers or picks a workflow; the dashboard shows
      // which model did it and how many tokens it used.
      return { ...value, provider: provider.name, model: provider.model };
    },

    async checkTopicChange(request) {
      const { value } = await run("checkTopicChange", (entry) =>
        entry.checkTopicChange(request),
      );
      return value;
    },

    embeddings(texts) {
      // Embeddings use a fixed model and endpoint, independent of the chat
      // provider, so trying the second provider would repeat the same request.
      return providers[0].embeddings(texts);
    },
  };
}
