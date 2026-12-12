/**
 * AI provider selection from the environment.
 *
 * Keys are read lazily (a provider only fails when it is actually used), so a
 * missing key never prevents the app from booting or blocks the fallback
 * provider.
 */

import type { AiProviderName } from "@/lib/ai/types";

/**
 * Fallback model ids for the legacy app-wide service (embeddings only).
 * Chatbots always use the catalog in `@/lib/ai/models` instead, so changing
 * these values never changes which model answers a chatbot.
 *
 * $0.30 / 1M input and $2.50 / 1M output (standard, 2026-12-12):
 * https://ai.google.dev/gemini-api/docs/pricing
 */
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
/**
 * OpenAI's most efficient model for focused, high-volume tasks.
 * $0.10 / 1M input tokens and $0.50 / 1M output tokens (standard, short context)
 * on 2026-12-11: https://developers.openai.com/api/docs/pricing
 */
export const DEFAULT_OPENAI_MODEL = "gpt-6-luna";

export type AiSettings = {
  provider: AiProviderName;
  geminiModel: string;
  openaiModel: string;
  geminiKey: string | null;
  openaiKey: string | null;
};

function text(value: string | undefined): string | null {
  const trimmed = (value ?? "").trim();
  return trimmed ? trimmed : null;
}

export function aiSettings(
  env: Record<string, string | undefined> = process.env,
): AiSettings {
  const requested = (env.AI_PROVIDER ?? "").trim().toLowerCase();
  const provider: AiProviderName = requested === "openai" ? "openai" : "gemini";

  return {
    provider,
    geminiModel: text(env.GEMINI_MODEL) ?? DEFAULT_GEMINI_MODEL,
    openaiModel: text(env.OPENAI_MODEL) ?? DEFAULT_OPENAI_MODEL,
    geminiKey: text(env.GEMINI_API_KEY),
    openaiKey: text(env.OPENAI_API_KEY),
  };
}

/**
 * Primary provider first; the other provider is appended only when its key is
 * set, so a 429/timeout can fall back without a second misconfigured attempt.
 */
export function providerChain(settings: AiSettings): AiProviderName[] {
  const secondary: AiProviderName =
    settings.provider === "gemini" ? "openai" : "gemini";
  const secondaryKey =
    secondary === "gemini" ? settings.geminiKey : settings.openaiKey;

  return secondaryKey ? [settings.provider, secondary] : [settings.provider];
}
