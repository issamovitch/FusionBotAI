/**
 * Constructs a provider with an explicit key and model.
 *
 * Used by the per-bot resolver and by API-key validation, so only one place
 * knows how each SDK is instantiated.
 */

import { createGeminiProvider } from "@/lib/ai/gemini";
import { createOpenAiProvider } from "@/lib/ai/openai";
import { createZaiProvider } from "@/lib/ai/zai";
import type { AiProvider, AiProviderName } from "@/lib/ai/types";

export type ProviderOptions = {
  model: string;
  /** Omit to use the platform key from the environment. */
  apiKey?: string;
};

export function createProvider(
  name: AiProviderName,
  options: ProviderOptions,
): AiProvider {
  if (name === "gemini") {
    return createGeminiProvider({ model: options.model, apiKey: options.apiKey });
  }
  if (name === "zai") {
    return createZaiProvider({ model: options.model, apiKey: options.apiKey });
  }
  return createOpenAiProvider({ model: options.model, apiKey: options.apiKey });
}
