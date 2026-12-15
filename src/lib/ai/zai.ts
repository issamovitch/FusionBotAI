/**
 * Z.ai (GLM) provider over its OpenAI-compatible Chat Completions endpoint.
 *
 * Z.ai serves `POST https://api.z.ai/api/paas/v4/chat/completions`, so the
 * official `openai` package works with a custom `baseURL`. The fixed embedding
 * model is never changed here.
 *
 * The SDK call is wrapped in a transport so request building and response
 * parsing can be exercised without the network.
 */

import OpenAI from "openai";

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

const ZAI_BASE_URL = "https://api.z.ai/api/paas/v4";
const DEFAULT_ZAI_MODEL = "glm-4.7-flash";

const CHAT_TIMEOUT_MS = 30_000;
const ROUTING_TIMEOUT_MS = 20_000;

type ZaiChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ZaiFunctionTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type ZaiTransportRequest = {
  model: string;
  messages: ZaiChatMessage[];
  tools?: ZaiFunctionTool[];
  tool_choice?: "auto";
  temperature?: number;
  /** Structured output when the provider supports it. */
  response_format?:
    | { type: "json_object" }
    | {
        type: "json_schema";
        json_schema: {
          name: string;
          strict: boolean;
          schema: Record<string, unknown>;
        };
      };
  /** Z.ai accepts the classic Chat Completions `max_tokens` field. */
  max_tokens?: number;
  timeoutMs: number;
};

export type ZaiResponseLike = {
  choices?: Array<{
    message?: {
      content?: string | null;
      tool_calls?: Array<{
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
    };
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
};

export type ZaiTransport = (
  request: ZaiTransportRequest,
) => Promise<ZaiResponseLike>;

function sdkTransport(options: { apiKey?: string }): ZaiTransport {
  let client: OpenAI | null = null;

  return async (request) => {
    if (!client) {
      const apiKey = options.apiKey ?? process.env.ZAI_API_KEY;
      if (!apiKey) {
        throw new AiConfigurationError("ZAI_API_KEY is not set.");
      }
      client = new OpenAI({
        apiKey,
        baseURL: ZAI_BASE_URL,
        maxRetries: 0,
      });
    }

    const { timeoutMs, ...body } = request;

    const response = await client.chat.completions.create(body, {
      timeout: timeoutMs,
    });

    return response as unknown as ZaiResponseLike;
  };
}

function toChatMessages(
  systemInstruction: string,
  history: AiHistoryMessage[],
): ZaiChatMessage[] {
  const messages: ZaiChatMessage[] = [];

  if (systemInstruction.trim()) {
    messages.push({ role: "system", content: systemInstruction });
  }

  for (const message of history) {
    messages.push({
      role: message.role === "user" ? "user" : "assistant",
      content: message.content,
    });
  }

  return messages;
}

function readText(response: ZaiResponseLike): string {
  return response.choices?.[0]?.message?.content ?? "";
}

function readToolCall(response: ZaiResponseLike): {
  name: string;
  arguments: Record<string, unknown>;
} | null {
  const call = response.choices?.[0]?.message?.tool_calls?.find(
    (entry) => entry.function?.name,
  );
  if (!call?.function?.name) return null;

  let args: unknown = {};
  if (call.function.arguments) {
    try {
      args = JSON.parse(call.function.arguments);
    } catch {
      args = {};
    }
  }

  return {
    name: call.function.name,
    arguments:
      args && typeof args === "object" && !Array.isArray(args)
        ? (args as Record<string, unknown>)
        : {},
  };
}

export function createZaiProvider(options: {
  apiKey?: string;
  model?: string;
  transport?: ZaiTransport;
} = {}): AiProvider {
  const model =
    options.model?.trim() ||
    process.env.ZAI_MODEL?.trim() ||
    DEFAULT_ZAI_MODEL;
  const transport =
    options.transport ?? sdkTransport({ apiKey: options.apiKey });

  return {
    name: "zai",
    model,

    async chat({
      systemInstruction,
      history,
      maxOutputTokens,
      responseSchema,
    }: AiChatRequest): Promise<AiChatReply> {
      const response = await transport({
        model,
        messages: toChatMessages(systemInstruction, history),
        temperature: 0.4,
        max_tokens: maxOutputTokens,
        ...(responseSchema
          ? {
              response_format: {
                type: "json_schema" as const,
                json_schema: {
                  name: responseSchema.name,
                  strict: true,
                  schema: responseSchema.schema,
                },
              },
            }
          : {}),
        timeoutMs: CHAT_TIMEOUT_MS,
      });

      return {
        text: readText(response).trim(),
        tokensIn: response.usage?.prompt_tokens ?? 0,
        tokensOut: response.usage?.completion_tokens ?? 0,
      };
    },

    async route({
      systemInstruction,
      history,
      tools,
    }: AiRouteRequest): Promise<AiRouteDecision | null> {
      const response = await transport({
        model,
        messages: toChatMessages(systemInstruction, history),
        tools:
          tools.length > 0
            ? tools.map((tool) => ({
                type: "function" as const,
                function: {
                  name: tool.name,
                  description: tool.description,
                  parameters: tool.parameters,
                },
              }))
            : undefined,
        tool_choice: tools.length > 0 ? "auto" : undefined,
        temperature: 0.2,
        timeoutMs: ROUTING_TIMEOUT_MS,
      });

      const tokensIn = response.usage?.prompt_tokens ?? 0;
      const tokensOut = response.usage?.completion_tokens ?? 0;
      const call = readToolCall(response);
      if (call) {
        return {
          kind: "tool",
          name: call.name,
          arguments: call.arguments,
          tokensIn,
          tokensOut,
        };
      }

      const text = readText(response).trim();
      if (!text) return null;
      return { kind: "answer", text, tokensIn, tokensOut };
    },

    async checkCredentials(): Promise<void> {
      // Smallest useful generation: proves the key, model and endpoint work.
      await transport({
        model,
        messages: [{ role: "user", content: "Reply with OK." }],
        temperature: 0,
        max_tokens: 16,
        timeoutMs: 15_000,
      });
    },

    async embeddings(texts: string[]): Promise<number[][]> {
      // Fixed embedding model/config: switching chat providers never changes
      // the vectors stored in `Chunk`.
      return embedTexts(texts);
    },
  };
}
