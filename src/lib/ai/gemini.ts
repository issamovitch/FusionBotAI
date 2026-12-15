/**
 * Gemini provider (@google/genai).
 *
 * The SDK call is wrapped in a small transport function so tests can run the
 * exact same request/response logic against a fake client.
 */

import {
  FunctionCallingConfigMode,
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
  type AiRouteDecision,
  type AiRouteRequest,
} from "@/lib/ai/types";
import { DEFAULT_GEMINI_MODEL } from "@/lib/ai/config";

const CHAT_TIMEOUT_MS = 30_000;
const ROUTING_TIMEOUT_MS = 20_000;

type GeminiPart = { text?: string; thought?: boolean; [key: string]: unknown };

export type GeminiResponseLike = {
  text?: string;
  functionCalls?: Array<{ name?: string; args?: Record<string, unknown> }>;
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

    async chat({ systemInstruction, history, maxOutputTokens, responseSchema }: AiChatRequest): Promise<AiChatReply> {
      const response = await transport({
        model,
        contents: toChatContents(history),
        config: {
          systemInstruction: systemInstruction || undefined,
          temperature: 0.4,
          maxOutputTokens,
          ...(responseSchema
            ? {
                responseMimeType: "application/json",
                responseJsonSchema: responseSchema.schema,
              }
            : {}),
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

    async route({
      systemInstruction,
      history,
      tools,
    }: AiRouteRequest): Promise<AiRouteDecision | null> {
      const response = await transport({
        model,
        contents: toChatContents(history),
        config: {
          systemInstruction: systemInstruction || undefined,
          temperature: 0.2,
          tools:
            tools.length > 0
              ? [
                  {
                    functionDeclarations: tools.map((tool) => ({
                      name: tool.name,
                      description: tool.description,
                      parametersJsonSchema: tool.parameters,
                    })),
                  },
                ]
              : undefined,
          toolConfig:
            tools.length > 0
              ? {
                  functionCallingConfig: {
                    mode: FunctionCallingConfigMode.AUTO,
                  },
                }
              : undefined,
          abortSignal: AbortSignal.timeout(ROUTING_TIMEOUT_MS),
        },
      });

      const tokensIn = response.usageMetadata?.promptTokenCount ?? 0;
      const tokensOut = response.usageMetadata?.candidatesTokenCount ?? 0;
      const call = response.functionCalls?.[0];
      if (call?.name) {
        return {
          kind: "tool",
          name: call.name,
          arguments: call.args ?? {},
          tokensIn,
          tokensOut,
        };
      }

      const parts = (response.candidates?.[0]?.content?.parts ?? []) as unknown[];
      const text =
        (response.text ??
          (parts as GeminiPart[])
            .map((part) => (typeof part.text === "string" ? part.text : ""))
            .join("")
        ).trim();
      if (!text) return null;
      return { kind: "answer", text, tokensIn, tokensOut };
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
