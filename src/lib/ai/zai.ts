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
} from "@/lib/ai/types";

const ZAI_BASE_URL = "https://api.z.ai/api/paas/v4";
const DEFAULT_ZAI_MODEL = "glm-4.7-flash";

const CHAT_TIMEOUT_MS = 30_000;

type ZaiChatMessage = {
  role: "system" | "user" | "assistant";
  content: string;
};

export type ZaiTransportRequest = {
  model: string;
  messages: ZaiChatMessage[];
  temperature?: number;
  /** Z.ai accepts the classic Chat Completions `max_tokens` field. */
  max_tokens?: number;
  timeoutMs: number;
};

export type ZaiResponseLike = {
  choices?: Array<{
    message?: {
      content?: string | null;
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
    }: AiChatRequest): Promise<AiChatReply> {
      const response = await transport({
        model,
        messages: toChatMessages(systemInstruction, history),
        temperature: 0.4,
        max_tokens: maxOutputTokens,
        timeoutMs: CHAT_TIMEOUT_MS,
      });

      return {
        text: readText(response).trim(),
        tokensIn: response.usage?.prompt_tokens ?? 0,
        tokensOut: response.usage?.completion_tokens ?? 0,
      };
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
