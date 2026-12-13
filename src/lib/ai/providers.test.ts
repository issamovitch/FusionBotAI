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
