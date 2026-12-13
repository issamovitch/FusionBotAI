import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_MODEL,
  aiSettings,
  providerChain,
} from "@/lib/ai/config";
import {
  createGeminiProvider,
  type GeminiResponseLike,
  type GeminiTransport,
  type GeminiTransportRequest,
} from "@/lib/ai/gemini";
import {
  createOpenAiProvider,
  type OpenAiResponseLike,
  type OpenAiTransport,
  type OpenAiTransportRequest,
} from "@/lib/ai/openai";
import { AiConfigurationError, type AiProvider } from "@/lib/ai/types";
import type { RequiredField } from "@/lib/workflows/required-fields";
import type { WorkflowSnapshot } from "@/lib/workflows/types";

const ORDER_FIELD: RequiredField = {
  name: "order_id",
  description: "The customer's order number (4 to 10 digits).",
  type: "custom",
  pattern: "^\\d{4,10}$",
};

const ORDER_WORKFLOW: WorkflowSnapshot = {
  id: "wf_order",
  botId: "bot_1",
  name: "Order status",
  triggerType: "intent",
  triggerDescription: "Visitor asks about an order.",
  keywords: [],
  keywordMode: "contains",
  requiredFields: [ORDER_FIELD],
  active: true,
};

function geminiTransport(
  response: GeminiResponseLike,
  capture?: (request: GeminiTransportRequest) => void,
): GeminiTransport {
  return async (request) => {
    capture?.(request);
    return response;
  };
}

function openAiTransport(
  response: OpenAiResponseLike,
  capture?: (request: OpenAiTransportRequest) => void,
): OpenAiTransport {
  return async (request) => {
    capture?.(request);
    return response;
  };
}

/** Runs the same assertion against both providers with equivalent responses. */
async function bothProviders<T>(
  gemini: {
    response: GeminiResponseLike;
    capture?: (request: GeminiTransportRequest) => void;
  },
  openai: {
    response: OpenAiResponseLike;
    capture?: (request: OpenAiTransportRequest) => void;
  },
  run: (provider: AiProvider, name: "gemini" | "openai") => Promise<T>,
): Promise<{ gemini: T; openai: T }> {
  const geminiProvider = createGeminiProvider({
    model: "gemini-test",
    transport: geminiTransport(gemini.response, gemini.capture),
  });
  const openAiProvider = createOpenAiProvider({
    model: "openai-test",
    transport: openAiTransport(openai.response, openai.capture),
  });

  return {
    gemini: await run(geminiProvider, "gemini"),
    openai: await run(openAiProvider, "openai"),
  };
}

test("chat returns the same text and token counts from both providers", async () => {
  let geminiRequest: GeminiTransportRequest | null = null;
  let openAiRequest: OpenAiTransportRequest | null = null;

  const results = await bothProviders(
    {
      capture: (request) => {
        geminiRequest = request;
      },
      response: {
        text: "Hi there!",
        candidates: [{ content: { parts: [{ text: "Hi there!" }] } }],
        usageMetadata: { promptTokenCount: 11, candidatesTokenCount: 7 },
      },
    },
    {
      capture: (request) => {
        openAiRequest = request;
      },
      response: {
        output_text: "Hi there!",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "Hi there!" }],
          },
        ],
        usage: { input_tokens: 11, output_tokens: 7 },
      },
    },
    (provider) =>
      provider.chat({
        systemInstruction: "You are helpful.",
        history: [
          { role: "user", content: "hi" },
          { role: "assistant", content: "hello" },
          { role: "user", content: "how are you?" },
        ],
      }),
  );

  assert.equal(results.gemini.text, "Hi there!");
  assert.equal(results.openai.text, "Hi there!");
  assert.equal(results.gemini.tokensIn, 11);
  assert.equal(results.openai.tokensIn, 11);
  assert.equal(results.gemini.tokensOut, 7);
  assert.equal(results.openai.tokensOut, 7);

  assert.ok(geminiRequest);
  assert.deepEqual(
    (geminiRequest as unknown as GeminiTransportRequest).contents,
    [
      { role: "user", parts: [{ text: "hi" }] },
      { role: "model", parts: [{ text: "hello" }] },
      { role: "user", parts: [{ text: "how are you?" }] },
    ],
  );
  assert.equal(
    (geminiRequest as unknown as GeminiTransportRequest).config.systemInstruction,
    "You are helpful.",
  );

  assert.ok(openAiRequest);
  assert.deepEqual((openAiRequest as unknown as OpenAiTransportRequest).input, [
    { role: "user", content: "hi" },
    { role: "assistant", content: "hello" },
    { role: "user", content: "how are you?" },
  ]);
  assert.equal(
    (openAiRequest as unknown as OpenAiTransportRequest).instructions!,
    "You are helpful.",
  );
});

test("gemini reuses its own parts but never OpenAI parts", async () => {
  let geminiRequest: GeminiTransportRequest | null = null;

  await createGeminiProvider({
    model: "gemini-test",
    transport: geminiTransport(
      { text: "ok", candidates: [{ content: { parts: [{ text: "ok" }] } }] },
      (request) => {
        geminiRequest = request;
      },
    ),
  }).chat({
    systemInstruction: "",
    history: [
      {
        role: "assistant",
        content: "first",
        parts: [{ text: "first", thoughtSignature: "sig-1" }],
      },
      {
        role: "assistant",
        content: "second",
        parts: [{ type: "text", text: "second" }],
      },
    ],
  });

  assert.ok(geminiRequest);
  const contents = (geminiRequest as unknown as GeminiTransportRequest)
    .contents as Array<{ parts: Array<Record<string, unknown>> }>;
  assert.deepEqual(contents[0].parts, [
    { text: "first", thoughtSignature: "sig-1" },
  ]);
  assert.deepEqual(contents[1].parts, [{ text: "second" }]);
});

test("intent routing calls the same workflow tool with the same fields", async () => {
  const geminiArgs = { reason: "asks about an order", order_id: "12345" };
  const openAiArgs = { reason: "asks about an order", order_id: "12345" };

  let geminiRequest: GeminiTransportRequest | null = null;
  let openAiRequest: OpenAiTransportRequest | null = null;

  const results = await bothProviders(
    {
      capture: (request) => {
        geminiRequest = request;
      },
      response: {
        functionCalls: [{ name: "run_workflow_1", args: geminiArgs }],
        usageMetadata: { promptTokenCount: 20, candidatesTokenCount: 5 },
      },
    },
    {
      capture: (request) => {
        openAiRequest = request;
      },
      response: {
        output: [
          {
            type: "function_call",
            name: "run_workflow_1",
            arguments: JSON.stringify(openAiArgs),
          },
        ],
        usage: { input_tokens: 20, output_tokens: 5 },
      },
    },
    (provider) =>
      provider.routeIntent({
        systemInstruction: "You are helpful.",
        history: [{ role: "user", content: "where is order 12345?" }],
        message: "where is order 12345?",
        workflows: [ORDER_WORKFLOW],
      }),
  );

  const expected = {
    kind: "workflow",
    workflowId: "wf_order",
    reason: "asks about an order",
    fields: { order_id: "12345" },
    // Routing usage is reported so the dashboard "Why" panel can show tokens.
    tokensIn: 20,
    tokensOut: 5,
  };

  assert.deepEqual(results.gemini, expected);
  assert.deepEqual(results.openai, expected);

  // Identical tool schema and routing instructions for both providers.
  const geminiConfig = (geminiRequest as unknown as GeminiTransportRequest)
    .config as {
    systemInstruction: string;
    temperature: number;
    tools: Array<{ functionDeclarations: Array<Record<string, unknown>> }>;
  };
  const openAiReq = openAiRequest as unknown as OpenAiTransportRequest;

  assert.equal(geminiConfig.temperature, 0.2);
  // GPT-6 rejects `temperature`, so the OpenAI request must not send it.
  assert.equal("temperature" in openAiReq, false);
  assert.equal(geminiConfig.systemInstruction, openAiReq.instructions);

  const geminiTool = geminiConfig.tools[0].functionDeclarations[0];
  const openAiTool = openAiReq.tools![0];
  assert.equal(geminiTool.name, openAiTool.name);
  assert.equal(geminiTool.description, openAiTool.description);
  assert.deepEqual(geminiTool.parametersJsonSchema, openAiTool.parameters);
});

test("intent routing answers normally with the same text and tokens", async () => {
  const results = await bothProviders(
    {
      response: {
        text: "We are open 9 to 5.",
        candidates: [{ content: { parts: [{ text: "We are open 9 to 5." }] } }],
        usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 6 },
      },
    },
    {
      response: {
        output_text: "We are open 9 to 5.",
        output: [
          {
            type: "message",
            content: [{ type: "output_text", text: "We are open 9 to 5." }],
          },
        ],
        usage: { input_tokens: 9, output_tokens: 6 },
      },
    },
    (provider) =>
      provider.routeIntent({
        systemInstruction: "",
        history: [{ role: "user", content: "opening hours?" }],
        message: "opening hours?",
        workflows: [ORDER_WORKFLOW],
      }),
  );

  assert.deepEqual(results.gemini, {
    kind: "answer",
    text: "We are open 9 to 5.",
    parts: [{ text: "We are open 9 to 5." }],
    tokensIn: 9,
    tokensOut: 6,
  });
  assert.deepEqual(results.openai, {
    kind: "answer",
    text: "We are open 9 to 5.",
    parts: [],
    tokensIn: 9,
    tokensOut: 6,
  });
});

test("unknown tools and malformed arguments are handled identically", async () => {
  const unknown = await bothProviders(
    {
      response: {
        functionCalls: [{ name: "run_workflow_99", args: {} }],
        text: "Let me help with that.",
      },
    },
    {
      response: {
        output: [{ type: "function_call", name: "run_workflow_99", arguments: "{}" }],
        output_text: "Let me help with that.",
      },
    },
    (provider) =>
      provider.routeIntent({
        systemInstruction: "",
        history: [],
        message: "hello",
        workflows: [ORDER_WORKFLOW],
      }),
  );

  assert.equal(unknown.gemini?.kind, "answer");
  assert.equal(unknown.openai?.kind, "answer");

  // No usable text either: both return null.
  const empty = await bothProviders(
    { response: { functionCalls: [{ name: "bogus", args: {} }] } },
    { response: { output: [{ type: "function_call", name: "bogus", arguments: "{}" }] } },
    (provider) =>
      provider.routeIntent({
        systemInstruction: "",
        history: [],
        message: "hello",
        workflows: [ORDER_WORKFLOW],
      }),
  );
  assert.equal(empty.gemini, null);
  assert.equal(empty.openai, null);

  // A non-string field value is not extracted by either provider.
  const badField = await bothProviders(
    { response: { functionCalls: [{ name: "run_workflow_1", args: { order_id: 123 } }] } },
    {
      response: {
        output: [
          { type: "function_call", name: "run_workflow_1", arguments: '{"order_id":123}' },
        ],
      },
    },
    (provider) =>
      provider.routeIntent({
        systemInstruction: "",
        history: [],
        message: "order",
        workflows: [ORDER_WORKFLOW],
      }),
  );
  assert.deepEqual(badField.gemini, {
    kind: "workflow",
    workflowId: "wf_order",
    reason: undefined,
    fields: {},
    // No usage in this fake response, so the token counters default to 0.
    tokensIn: 0,
    tokensOut: 0,
  });
  assert.deepEqual(badField.openai, badField.gemini);
});

test("the escape check parses JSON identically and uses a cheap request", async () => {
  let geminiRequest: GeminiTransportRequest | null = null;
  let openAiRequest: OpenAiTransportRequest | null = null;

  const results = await bothProviders(
    {
      capture: (request) => {
        geminiRequest = request;
      },
      response: { text: '{"cancel":true,"reason":"asks about pricing"}' },
    },
    {
      capture: (request) => {
        openAiRequest = request;
      },
      response: { output_text: '{"cancel":true,"reason":"asks about pricing"}' },
    },
    (provider) =>
      provider.checkTopicChange({
        workflowName: "Order status",
        question: "What's your order number?",
        message: "how much is it?",
        history: [{ role: "user", content: "track my order" }],
      }),
  );

  assert.deepEqual(results.gemini, {
    cancel: true,
    reason: "asks about pricing",
  });
  assert.deepEqual(results.openai, results.gemini);

  const geminiConfig = (geminiRequest as unknown as GeminiTransportRequest)
    .config as Record<string, unknown>;
  assert.equal(geminiConfig.temperature, 0);
  assert.equal(geminiConfig.responseMimeType, "application/json");
  assert.deepEqual(geminiConfig.thinkingConfig, { thinkingBudget: 0 });

  const openAiReq = openAiRequest as unknown as OpenAiTransportRequest;
  assert.equal("temperature" in openAiReq, false);
  assert.equal(openAiReq.max_output_tokens, 200);
  assert.deepEqual(openAiReq.reasoning, { effort: "none" });
  assert.equal(openAiReq.text?.format.type, "json_schema");
  assert.equal(openAiReq.text?.format.strict, true);
});

test("malformed escape JSON never cancels the run", async () => {
  const results = await bothProviders(
    { response: { text: "no idea" } },
    { response: { output_text: "{broken" } },
    (provider) =>
      provider.checkTopicChange({
        workflowName: "Order status",
        question: "Order number?",
        message: "london",
        history: [],
      }),
  );

  assert.deepEqual(results.gemini, { cancel: false });
  assert.deepEqual(results.openai, { cancel: false });
});

test("missing API keys raise a configuration error instead of crashing", async () => {
  await assert.rejects(
    createGeminiProvider({ apiKey: "" }).chat({
      systemInstruction: "",
      history: [{ role: "user", content: "hi" }],
    }),
    AiConfigurationError,
  );

  await assert.rejects(
    createOpenAiProvider({ apiKey: "" }).chat({
      systemInstruction: "",
      history: [{ role: "user", content: "hi" }],
    }),
    AiConfigurationError,
  );
});

test("provider settings and fallback chain come from the environment", () => {
  const defaults = aiSettings({});
  assert.equal(defaults.provider, "gemini");
  assert.equal(defaults.geminiModel, DEFAULT_GEMINI_MODEL);
  assert.equal(defaults.openaiModel, DEFAULT_OPENAI_MODEL);
  assert.equal(DEFAULT_GEMINI_MODEL, "gemini-3.5-flash-lite");
  assert.equal(DEFAULT_OPENAI_MODEL, "gpt-6-luna");
  assert.deepEqual(providerChain(defaults), ["gemini"]);

  const openai = aiSettings({
    AI_PROVIDER: "openai",
    OPENAI_API_KEY: "sk-test",
    GEMINI_API_KEY: "gem-test",
    OPENAI_MODEL: "gpt-custom",
    GEMINI_MODEL: "gemini-custom",
  });

  assert.equal(openai.provider, "openai");
  assert.equal(openai.openaiModel, "gpt-custom");
  assert.equal(openai.geminiModel, "gemini-custom");
  assert.deepEqual(providerChain(openai), ["openai", "gemini"]);

  const noSecondary = aiSettings({
    AI_PROVIDER: "openai",
    OPENAI_API_KEY: "sk-test",
  });
  assert.deepEqual(providerChain(noSecondary), ["openai"]);

  // Unknown values fall back to Gemini, never to an unconfigured provider.
  const invalid = aiSettings({ AI_PROVIDER: "anthropic" });
  assert.equal(invalid.provider, "gemini");
});
