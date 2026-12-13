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
  buildWorkflowTools,
  parseAnswerText,
  parseToolCall,
  parseTopicChange,
  routingHistory,
  routingSystemInstruction,
  TOPIC_CHANGE_SCHEMA,
  topicChangePrompt,
} from "@/lib/ai/routing";
import {
  AiConfigurationError,
  type AiChatReply,
  type AiChatRequest,
  type AiHistoryMessage,
  type AiIntentRequest,
  type AiProvider,
  type AiTopicCheckRequest,
} from "@/lib/ai/types";
import { DEFAULT_GEMINI_MODEL } from "@/lib/ai/config";
import type {
  IntentRouteDecision,
  TopicChangeDecision,
} from "@/lib/workflows/types";

const CHAT_TIMEOUT_MS = 30_000;
const ROUTING_TIMEOUT_MS = 20_000;
const TOPIC_TIMEOUT_MS = 10_000;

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

/**
 * Reuses stored parts only when they were written by Gemini (native parts have
 * no `type` field). OpenAI parts fall back to plain text, so switching
 * providers mid-conversation can never send an invalid part to Gemini.
 */
function nativeParts(value: unknown): GeminiPart[] | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const usable = value.every(
    (part) =>
      Boolean(part) &&
      typeof part === "object" &&
      !Array.isArray(part) &&
      !("type" in (part as Record<string, unknown>)),
  );
  return usable ? (value as GeminiPart[]) : null;
}

function toChatContents(history: AiHistoryMessage[]) {
  return history.map((message) => ({
    role: message.role === "user" ? "user" : "model",
    parts: nativeParts(message.parts) ?? [{ text: message.content }],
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
        parts,
        tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
        tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      };
    },

    async routeIntent({
      systemInstruction,
      history,
      message,
      workflows,
    }: AiIntentRequest): Promise<IntentRouteDecision | null> {
      const tools = buildWorkflowTools(workflows);

      const response = await transport({
        model,
        contents: routingHistory(history, message).map((entry) => ({
          role: entry.role === "user" ? "user" : "model",
          parts: [{ text: entry.content }],
        })),
        config: {
          systemInstruction: routingSystemInstruction(systemInstruction),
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

      const call = response.functionCalls?.[0];
      const decision = parseToolCall(
        tools,
        call ? { name: call.name, args: call.args } : null,
      );
      if (decision?.kind === "workflow") {
        return {
          ...decision,
          tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
          tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
        };
      }

      const text = parseAnswerText(response.text);
      if (!text) return null;

      return {
        kind: "answer",
        text,
        parts: (response.candidates?.[0]?.content?.parts ?? []) as unknown[],
        tokensIn: response.usageMetadata?.promptTokenCount ?? 0,
        tokensOut: response.usageMetadata?.candidatesTokenCount ?? 0,
      };
    },

    async checkTopicChange(
      request: AiTopicCheckRequest,
    ): Promise<TopicChangeDecision> {
      const response = await transport({
        model,
        contents: [
          { role: "user", parts: [{ text: topicChangePrompt(request) }] },
        ],
        config: {
          temperature: 0,
          maxOutputTokens: 200,
          // One-word decision: skipping thinking keeps the escape check cheap.
          thinkingConfig: { thinkingBudget: 0 },
          responseMimeType: "application/json",
          responseJsonSchema: TOPIC_CHANGE_SCHEMA,
          abortSignal: AbortSignal.timeout(TOPIC_TIMEOUT_MS),
        },
      });

      return parseTopicChange(response.text);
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
