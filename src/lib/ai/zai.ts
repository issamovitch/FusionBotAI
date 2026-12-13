/**
 * Z.ai (GLM) provider over its OpenAI-compatible Chat Completions endpoint.
 *
 * Z.ai serves `POST https://api.z.ai/api/paas/v4/chat/completions`, so the
 * official `openai` package works with a custom `baseURL`. Function calling is
 * used for workflow tools; the escape check asks for JSON in the prompt and
 * parses it leniently, because Z.ai does not guarantee a strict JSON schema
 * mode. The fixed embedding model is never changed here.
 *
 * The SDK call is wrapped in a transport so request building and response
 * parsing can be exercised without the network.
 */

import OpenAI from "openai";

import { embedTexts } from "@/lib/ai/embeddings";
import {
  buildWorkflowTools,
  parseAnswerText,
  parseToolCall,
  parseTopicChange,
  routingHistory,
  routingSystemInstruction,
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

const ZAI_BASE_URL = "https://api.z.ai/api/paas/v4";
const DEFAULT_ZAI_MODEL = "glm-4.7-flash";

const CHAT_TIMEOUT_MS = 30_000;
const ROUTING_TIMEOUT_MS = 20_000;
const TOPIC_TIMEOUT_MS = 10_000;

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
  name?: string;
  args: unknown;
} | null {
  const call = response.choices?.[0]?.message?.tool_calls?.find(
    (entry) => entry.type === "function" || entry.function?.name,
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

  return { name: call.function.name, args };
}

/**
 * The escape check is prompted with the shared instructions. GLM sometimes
 * wraps JSON in a code fence or adds a sentence, so the first object is
 * extracted before the shared parser validates it.
 */
function parseZaiTopicChange(text: string | null | undefined): TopicChangeDecision {
  const raw = (text ?? "").trim();
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  const candidate =
    start >= 0 && end > start ? raw.slice(start, end + 1) : raw;
  return parseTopicChange(candidate);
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
        // Plain text only: the stored parts stay valid for every provider.
        parts: [],
        tokensIn: response.usage?.prompt_tokens ?? 0,
        tokensOut: response.usage?.completion_tokens ?? 0,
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
        messages: toChatMessages(
          routingSystemInstruction(systemInstruction),
          routingHistory(history, message),
        ),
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

      const decision = parseToolCall(tools, readToolCall(response));
      if (decision?.kind === "workflow") {
        return {
          ...decision,
          tokensIn: response.usage?.prompt_tokens ?? 0,
          tokensOut: response.usage?.completion_tokens ?? 0,
        };
      }

      const text = parseAnswerText(readText(response));
      if (!text) return null;

      return {
        kind: "answer",
        text,
        parts: [],
        tokensIn: response.usage?.prompt_tokens ?? 0,
        tokensOut: response.usage?.completion_tokens ?? 0,
      };
    },

    async checkTopicChange(
      request: AiTopicCheckRequest,
    ): Promise<TopicChangeDecision> {
      const response = await transport({
        model,
        messages: [{ role: "user", content: topicChangePrompt(request) }],
        temperature: 0,
        max_tokens: 200,
        timeoutMs: TOPIC_TIMEOUT_MS,
      });

      return parseZaiTopicChange(readText(response));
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
