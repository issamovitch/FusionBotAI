/**
 * OpenAI provider (official `openai` package, Responses API).
 *
 * The SDK call is wrapped in a transport so tests can exercise request
 * building and response parsing without the network.
 */

import OpenAI from "openai";

import { DEFAULT_OPENAI_MODEL } from "@/lib/ai/config";
import { embedTexts } from "@/lib/ai/embeddings";
import {
  AiConfigurationError,
  type AiChatReply,
  type AiChatRequest,
  type AiHistoryMessage,
  type AiProvider,
} from "@/lib/ai/types";

const CHAT_TIMEOUT_MS = 30_000;

export type OpenAiResponseLike = {
  output_text?: string;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
  }>;
  usage?: { input_tokens?: number; output_tokens?: number } | null;
};

export type OpenAiTransportRequest = {
  model: string;
  instructions?: string;
  input: Array<{ role: "user" | "assistant"; content: string }>;
  /**
   * GPT-6 models reject `temperature` (400 unsupported_parameter), so it is
   * deliberately absent: the model's own default is used.
   */
  max_output_tokens?: number;
  reasoning?: { effort: "none" | "low" };
  store: boolean;
  timeoutMs: number;
};

export type OpenAiTransport = (
  request: OpenAiTransportRequest,
) => Promise<OpenAiResponseLike>;

function sdkTransport(options: { apiKey?: string }): OpenAiTransport {
  let client: OpenAI | null = null;

  return async (request) => {
    if (!client) {
      const apiKey = options.apiKey ?? process.env.OPENAI_API_KEY;
      if (!apiKey) {
        throw new AiConfigurationError("OPENAI_API_KEY is not set.");
      }
      client = new OpenAI({ apiKey, maxRetries: 0 });
    }

    // Built field by field so the SDK types validate every parameter name.
    const response = await client.responses.create(
      {
        model: request.model,
        instructions: request.instructions,
        input: request.input,
        max_output_tokens: request.max_output_tokens,
        reasoning: request.reasoning,
        store: request.store,
      },
      { timeout: request.timeoutMs },
    );

    return response as unknown as OpenAiResponseLike;
  };
}

function toChatInput(history: AiHistoryMessage[]) {
  return history.map((message) => ({
    role: message.role === "user" ? ("user" as const) : ("assistant" as const),
    content: message.content,
  }));
}

/** `output_text` when present, otherwise concatenate message text parts. */
function readOutputText(response: OpenAiResponseLike): string {
  if (typeof response.output_text === "string" && response.output_text.trim()) {
    return response.output_text;
  }

  const text: string[] = [];
  for (const item of response.output ?? []) {
    if (item.type !== "message") continue;
    for (const part of item.content ?? []) {
      if (part.type === "output_text" && typeof part.text === "string") {
        text.push(part.text);
      }
    }
  }
  return text.join("");
}

export function createOpenAiProvider(options: {
  apiKey?: string;
  model?: string;
  transport?: OpenAiTransport;
} = {}): AiProvider {
  const model =
    options.model?.trim() ||
    process.env.OPENAI_MODEL?.trim() ||
    DEFAULT_OPENAI_MODEL;
  const transport =
    options.transport ?? sdkTransport({ apiKey: options.apiKey });

  return {
    name: "openai",
    model,

    async chat({ systemInstruction, history, maxOutputTokens }: AiChatRequest): Promise<AiChatReply> {
      const response = await transport({
        model,
        instructions: systemInstruction || undefined,
        input: toChatInput(history),
        max_output_tokens: maxOutputTokens,
        store: false,
        timeoutMs: CHAT_TIMEOUT_MS,
      });

      return {
        text: readOutputText(response).trim(),
        tokensIn: response.usage?.input_tokens ?? 0,
        tokensOut: response.usage?.output_tokens ?? 0,
      };
    },

    async checkCredentials(): Promise<void> {
      // Smallest useful generation: proves the key, model and endpoint work.
      await transport({
        model,
        input: [{ role: "user", content: "Reply with OK." }],
        max_output_tokens: 16,
        reasoning: { effort: "none" },
        store: false,
        timeoutMs: 15_000,
      });
    },

    async embeddings(texts: string[]): Promise<number[][]> {
      // Same fixed embedding model/config as the Gemini provider.
      return embedTexts(texts);
    },
  };
}
