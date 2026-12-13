/**
 * Gemini provider (@google/genai).
 *
 * The SDK call is wrapped in a small transport function so tests can run the
 * exact same request/response logic against a fake client.
 */

import {
  GoogleGenAI,
  type GenerateContentParameters,
} from "@google/genai";

import { embedTexts } from "@/lib/ai/embeddings";
import {
  AiConfigurationError,
  type AiChatReply,
  type AiChatRequest,
  type AiHistoryMessage,
  type AiProvider,
} from "@/lib/ai/types";
import { DEFAULT_GEMINI_MODEL } from "@/lib/ai/config";

const CHAT_TIMEOUT_MS = 30_000;

type GeminiPart = { text?: string; thought?: boolean; [key: string]: unknown };

export type GeminiResponseLike = {
  text?: string;
  candidates?: Array<{ content?: { parts?: unknown[] } }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
  };
};

export type GeminiTransportRequest = {
  model: string;
  contents: unknown;
  config: Record<string, unknown>;
};

export type GeminiTransport = (
  request: GeminiTransportRequest,
) => Promise<GeminiResponseLike>;

function sdkTransport(options: {
  apiKey?: string;
}): GeminiTransport {
  let client: GoogleGenAI | null = null;

  return async (request) => {
    if (!client) {
      const apiKey = options.apiKey ?? process.env.GEMINI_API_KEY;
      if (!apiKey) {
        throw new AiConfigurationError("GEMINI_API_KEY is not set.");
      }
      client = new GoogleGenAI({
        apiKey,
        // Current Gemini models are served from the v1beta endpoint.
        httpOptions: { apiVersion: "v1beta" },
      });
    }

    const response = await client.models.generateContent({
      model: request.model,
      contents: request.contents as GenerateContentParameters["contents"],
      config: request.config as GenerateContentParameters["config"],
    });

    return response as GeminiResponseLike;
  };
}

function toChatContents(history: AiHistoryMessage[]) {
  return history.map((message) => ({
    role: message.role === "user" ? "user" : "model",
    parts: [{ text: message.content }],
  }));
}

export function createGeminiProvider(options: {
  apiKey?: string;
  model?: string;
  transport?: GeminiTransport;
} = {}): AiProvider {
  const model =
    options.model?.trim() ||
    process.env.GEMINI_MODEL?.trim() ||
    DEFAULT_GEMINI_MODEL;
  const transport =
    options.transport ?? sdkTransport({ apiKey: options.apiKey });

  return {
    name: "gemini",
    model,

    async chat({ systemInstruction, history, maxOutputTokens }: AiChatRequest): Promise<AiChatReply> {
      const response = await transport({
        model,
        contents: toChatContents(history),
        config: {
          systemInstruction: systemInstruction || undefined,
          temperature: 0.4,
          maxOutputTokens,
          abortSignal: AbortSignal.timeout(CHAT_TIMEOUT_MS),
        },
      });

      const parts = (response.candidates?.[0]?.content?.parts ?? []) as unknown[];
      const text =
        response.text ??
        (parts as GeminiPart[])
          .map((part) => (typeof part.text === "string" ? part.text : ""))
          .join("");

      return {
        text: text.trim(),
        tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
        tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      };
    },

    async checkCredentials(): Promise<void> {
      // Smallest useful generation: proves the key, model and endpoint work.
      await transport({
        model,
        contents: [{ role: "user", parts: [{ text: "Reply with OK." }] }],
        config: {
          temperature: 0,
          maxOutputTokens: 1,
          thinkingConfig: { thinkingBudget: 0 },
          abortSignal: AbortSignal.timeout(15_000),
        },
      });
    },

    async embeddings(texts: string[]): Promise<number[][]> {
      // Fixed embedding model/config: switching chat providers never changes
      // the vectors stored in `Chunk`.
      return embedTexts(texts);
    },
  };
}
