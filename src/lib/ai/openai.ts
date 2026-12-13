/**
 * OpenAI provider (official `openai` package, Responses API).
 *
 * Function calling is used for workflow tools and a strict JSON schema for the
 * escape check. The SDK call is wrapped in a transport so tests can exercise
 * request building and response parsing without the network.
 */

import OpenAI from "openai";

import { DEFAULT_OPENAI_MODEL } from "@/lib/ai/config";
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
import type {
  IntentRouteDecision,
  TopicChangeDecision,
} from "@/lib/workflows/types";

const CHAT_TIMEOUT_MS = 30_000;
const ROUTING_TIMEOUT_MS = 20_000;
const TOPIC_TIMEOUT_MS = 10_000;

export type OpenAiResponseLike = {
  output_text?: string;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: string }>;
    name?: string;
    arguments?: string;
  }>;
  usage?: { input_tokens?: number; output_tokens?: number } | null;
};

export type OpenAiFunctionTool = {
  type: "function";
  name: string;
  description: string;
  parameters: Record<string, unknown>;
  strict: boolean;
};

export type OpenAiTransportRequest = {
  model: string;
  instructions?: string;
  input: Array<{ role: "user" | "assistant"; content: string }>;
  tools?: OpenAiFunctionTool[];
  tool_choice?: "auto";
  /**
   * GPT-6 models reject `temperature` (400 unsupported_parameter), so it is
   * deliberately absent: the model's own default is used.
   */
  max_output_tokens?: number;
  reasoning?: { effort: "none" | "low" };
  text?: {
    format: {
      type: "json_schema";
      name: string;
      strict: boolean;
      schema: Record<string, unknown>;
    };
  };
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
        tools: request.tools,
        tool_choice: request.tool_choice,
        max_output_tokens: request.max_output_tokens,
        reasoning: request.reasoning,
        text: request.text,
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

function readToolCall(response: OpenAiResponseLike): {
  name?: string;
  args: unknown;
} | null {
  const call = (response.output ?? []).find(
    (item) => item.type === "function_call",
  );
  if (!call) return null;

  let args: unknown = {};
  if (call.arguments) {
    try {
      args = JSON.parse(call.arguments);
    } catch {
      args = {};
    }
  }

  return { name: call.name, args };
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
        // Plain text only: Gemini history ignores parts with a `type` field.
        parts: [],
        tokensIn: response.usage?.input_tokens ?? 0,
        tokensOut: response.usage?.output_tokens ?? 0,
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
        instructions: routingSystemInstruction(systemInstruction),
        input: routingHistory(history, message),
        tools:
          tools.length > 0
            ? tools.map((tool) => ({
                type: "function" as const,
                name: tool.name,
                description: tool.description,
                parameters: tool.parameters,
                strict: false,
              }))
            : undefined,
        tool_choice: tools.length > 0 ? "auto" : undefined,
        store: false,
        timeoutMs: ROUTING_TIMEOUT_MS,
      });

      const decision = parseToolCall(tools, readToolCall(response));
      if (decision?.kind === "workflow") {
        return {
          ...decision,
          tokensIn: response.usage?.input_tokens ?? 0,
          tokensOut: response.usage?.output_tokens ?? 0,
        };
      }

      const text = parseAnswerText(readOutputText(response));
      if (!text) return null;

      return {
        kind: "answer",
        text,
        parts: [],
        tokensIn: response.usage?.input_tokens ?? 0,
        tokensOut: response.usage?.output_tokens ?? 0,
      };
    },

    async checkTopicChange(
      request: AiTopicCheckRequest,
    ): Promise<TopicChangeDecision> {
      const response = await transport({
        model,
        input: [{ role: "user", content: topicChangePrompt(request) }],
        max_output_tokens: 200,
        reasoning: { effort: "none" },
        text: {
          format: {
            type: "json_schema",
            name: "topic_change",
            strict: true,
            schema: TOPIC_CHANGE_SCHEMA,
          },
        },
        store: false,
        timeoutMs: TOPIC_TIMEOUT_MS,
      });

      return parseTopicChange(readOutputText(response));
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
