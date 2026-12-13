import "server-only";

import { aiSettings, providerChain, type AiSettings } from "@/lib/ai/config";
import { createProvider } from "@/lib/ai/factory";
import { createAiService, type AiService } from "@/lib/ai/service";
import type {
  AiChatReply,
  AiChatRequest,
  AiProviderName,
} from "@/lib/ai/types";

let service: AiService | null = null;

function buildProvider(name: AiProviderName, settings: AiSettings) {
  return createProvider(name, {
    model: name === "gemini" ? settings.geminiModel : settings.openaiModel,
  });
}

/**
 * The app-wide AI service: `AI_PROVIDER` picks the primary provider and the
 * other provider is appended when its API key is set, for automatic fallback.
 */
export function getAiService(): AiService {
  if (!service) {
    const settings = aiSettings();
    service = createAiService({
      providers: providerChain(settings).map((name) =>
        buildProvider(name, settings),
      ),
    });
  }
  return service;
}

/** Normal knowledge-base answer. */
export function generateChatReply(request: AiChatRequest): Promise<AiChatReply> {
  return getAiService().chat(request);
}

/**
 * Embeddings stay on the existing fixed model (`EMBED_MODEL`), so switching
 * chat providers never invalidates stored vectors.
 */
export function embedTexts(texts: string[]): Promise<number[][]> {
  return getAiService().embeddings(texts);
}
