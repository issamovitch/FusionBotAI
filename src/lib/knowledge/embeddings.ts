import "server-only";

import { GoogleGenAI } from "@google/genai";

import {
  isAiProvider,
  providerLabel,
  resolveAiAccess,
} from "@/lib/ai/models";
import type { AiProviderName } from "@/lib/ai/types";
import {
  KB_EMBEDDING_MODELS,
  KB_VECTOR_DIMENSIONS,
} from "@/lib/knowledge/config";
import {
  KnowledgeBaseAccessError,
  knowledgeBaseAccess,
  type KnowledgeBaseBot,
} from "@/lib/knowledge/access";
import { decryptSecret } from "@/lib/secrets";

export type KnowledgeEmbeddingBot = KnowledgeBaseBot;

export type KnowledgeEmbeddingResult = {
  provider: AiProviderName;
  model: string;
  dimensions: typeof KB_VECTOR_DIMENSIONS;
  embeddings: number[][];
};

const DEFAULT_BATCH_SIZE = 32;
const DEFAULT_TIMEOUT_MS = 60_000;
const OPENAI_BASE_URL = "https://api.openai.com/v1";
const ZAI_BASE_URL = "https://api.z.ai/api/paas/v4";

function validateVector(
  value: unknown,
  provider: AiProviderName,
  model: string,
): number[] {
  if (!Array.isArray(value) || value.length !== KB_VECTOR_DIMENSIONS) {
    const actual = Array.isArray(value) ? value.length : 0;
    throw new Error(
      `${providerLabel(provider)} (${model}) returned ${actual} embedding dimensions; expected ${KB_VECTOR_DIMENSIONS}.`,
    );
  }
  return value.map((entry) => {
    const numeric = typeof entry === "number" ? entry : Number(entry);
    if (!Number.isFinite(numeric)) {
      throw new Error(
        `${providerLabel(provider)} (${model}) returned an invalid embedding value.`,
      );
    }
    return numeric;
  });
}

async function embedOpenAiCompatible({
  provider,
  model,
  apiKey,
  texts,
  timeoutMs,
  baseUrl,
}: {
  provider: "openai" | "zai";
  model: string;
  apiKey: string;
  texts: string[];
  timeoutMs: number;
  baseUrl: string;
}): Promise<number[][]> {
  const response = await fetch(`${baseUrl}/embeddings`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
    },
    body: JSON.stringify({
      model,
      input: texts,
      dimensions: KB_VECTOR_DIMENSIONS,
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });

  const raw = await response.text();
  if (!response.ok) {
    throw new Error(
      `${providerLabel(provider)} embedding request failed (HTTP ${response.status}). Check the saved key and connection.`,
    );
  }

  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new Error(`${providerLabel(provider)} returned invalid JSON.`);
  }

  const data = (payload as { data?: unknown }).data;
  if (!Array.isArray(data) || data.length !== texts.length) {
    throw new Error(
      `${providerLabel(provider)} returned ${
        Array.isArray(data) ? data.length : 0
      } embeddings for ${texts.length} inputs.`,
    );
  }

  const rows = data as Array<{ embedding?: unknown; index?: number }>;
  const ordered = rows.every((row) => typeof row.index === "number")
    ? [...rows].sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    : rows;

  return ordered.map((row) =>
    validateVector(row.embedding, provider, model),
  );
}

async function embedGemini({
  model,
  apiKey,
  texts,
  timeoutMs,
}: {
  model: string;
  apiKey: string;
  texts: string[];
  timeoutMs: number;
}): Promise<number[][]> {
  const client = new GoogleGenAI({
    apiKey,
    httpOptions: { apiVersion: "v1beta" },
  });
  const response = await client.models.embedContent({
    model,
    contents: texts,
    config: {
      outputDimensionality: KB_VECTOR_DIMENSIONS,
      abortSignal: AbortSignal.timeout(timeoutMs),
    },
  });

  const embeddings = response.embeddings;
  if (!Array.isArray(embeddings) || embeddings.length !== texts.length) {
    throw new Error(
      `Google Gemini returned ${
        Array.isArray(embeddings) ? embeddings.length : 0
      } embeddings for ${texts.length} inputs.`,
    );
  }

  return embeddings.map((entry) =>
    validateVector(entry.values, "gemini", model),
  );
}

/**
 * The single Knowledge Base embedding entry point.
 *
 * Uses the bot's own AI provider and key (never a platform key):
 * - OpenAI -> text-embedding-3-small
 * - Gemini -> gemini-embedding-001
 * - Z.ai   -> embedding-3
 * Every provider is requested at 1024 dimensions to match KnowledgeChunk.
 */
export async function embedKnowledgeTexts(
  bot: KnowledgeEmbeddingBot,
  texts: string[],
  options: { batchSize?: number; timeoutMs?: number } = {},
): Promise<KnowledgeEmbeddingResult> {
  const access = knowledgeBaseAccess(bot);
  if (!access.allowed) {
    throw new KnowledgeBaseAccessError(access);
  }

  const provider = resolveAiAccess(
    bot.aiAccess,
    bot.apiKeyProvider,
    Boolean(bot.apiKey),
  );
  if (!isAiProvider(provider)) {
    throw new KnowledgeBaseAccessError({
      allowed: false,
      reason: "own_key_required",
      message:
        "The Knowledge Base requires your own AI key. Choose an own-key option in Configurations to use it.",
    });
  }

  const model = KB_EMBEDDING_MODELS[provider];
  if (!bot.apiKey) {
    throw new KnowledgeBaseAccessError({
      allowed: false,
      reason: "key_missing",
      message: "Add your own AI key in Configurations to use the Knowledge Base.",
    });
  }

  let apiKey: string;
  try {
    apiKey = decryptSecret(bot.apiKey).trim();
  } catch {
    throw new Error(
      "The saved AI key could not be read. Save it again in Configurations.",
    );
  }
  if (!apiKey) {
    throw new Error(
      "Add your own AI key in Configurations to use the Knowledge Base.",
    );
  }

  if (texts.length === 0) {
    return {
      provider,
      model,
      dimensions: KB_VECTOR_DIMENSIONS,
      embeddings: [],
    };
  }

  const batchSize = Math.max(
    1,
    Math.min(options.batchSize ?? DEFAULT_BATCH_SIZE, 100),
  );
  const timeoutMs = Math.max(1_000, options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const embeddings: number[][] = [];

  for (let start = 0; start < texts.length; start += batchSize) {
    const batch = texts.slice(start, start + batchSize);
    if (provider === "gemini") {
      embeddings.push(
        ...(await embedGemini({ model, apiKey, texts: batch, timeoutMs })),
      );
    } else {
      embeddings.push(
        ...(await embedOpenAiCompatible({
          provider,
          model,
          apiKey,
          texts: batch,
          timeoutMs,
          baseUrl: provider === "openai" ? OPENAI_BASE_URL : ZAI_BASE_URL,
        })),
      );
    }
  }

  return {
    provider,
    model,
    dimensions: KB_VECTOR_DIMENSIONS,
    embeddings,
  };
}
