import assert from "node:assert/strict";
import test from "node:test";

import {
  describeAiFailure,
  resolveBotAi,
  validateProviderKey,
  type BotAiRecord,
} from "@/lib/ai/bot";
import type { ProviderOptions } from "@/lib/ai/factory";
import type { AiProvider, AiProviderName } from "@/lib/ai/types";
import { encryptSecret } from "@/lib/secrets";

const previousKey = process.env.ENCRYPTION_KEY;
process.env.ENCRYPTION_KEY = "c".repeat(64);

test.after(() => {
  if (previousKey === undefined) delete process.env.ENCRYPTION_KEY;
  else process.env.ENCRYPTION_KEY = previousKey;
});

const SETTINGS = {
  provider: "gemini" as const,
  geminiModel: "gemini-3.5-flash-lite",
  openaiModel: "gpt-6-luna",
  geminiKey: "platform-gemini-key",
  openaiKey: "platform-openai-key",
};

type Built = { name: AiProviderName; options: ProviderOptions };

function fakeProvider(name: AiProviderName, options: ProviderOptions): AiProvider {
  return {
    name,
    model: options.model,
    async chat() {
      return { text: "ok", parts: [], tokensIn: 1, tokensOut: 1 };
    },
    async routeIntent() {
      return null;
    },
    async checkTopicChange() {
      return { cancel: false };
    },
    async checkCredentials() {},
    async embeddings(texts) {
      return texts.map(() => [0]);
    },
  };
}

function recordingFactory(built: Built[]) {
  return (name: AiProviderName, options: ProviderOptions) => {
    built.push({ name, options });
    return fakeProvider(name, options);
  };
}

function bot(overrides: Partial<BotAiRecord>): BotAiRecord {
  return {
    aiAccess: null,
    aiProvider: null,
    model: null,
    apiKey: null,
    apiKeyProvider: null,
    ...overrides,
  };
}

test("free mode uses only the platform OpenAI key and GPT-6 Luna", () => {
  const built: Built[] = [];
  const ai = resolveBotAi(
    bot({ aiAccess: "free", aiProvider: "openai", model: "gpt-6-luna" }),
    { settings: SETTINGS, makeProvider: recordingFactory(built) },
  );

  assert.equal(ai.access, "free");
  assert.equal(ai.provider, "openai");
  assert.equal(ai.model, "gpt-6-luna");
  assert.equal(ai.modelLabel, "OpenAI GPT-6 Luna");
  assert.equal(ai.usesOwnKey, false);

  // Never a second provider: free mode has no Gemini fallback.
  assert.deepEqual(
    built.map((entry) => entry.name),
    ["openai"],
  );
  assert.equal(built[0].options.model, "gpt-6-luna");
  assert.equal(built[0].options.apiKey, "platform-openai-key");
  assert.equal(ai.service.providers.length, 1);
});

test("legacy rows without an access value become free", () => {
  const built: Built[] = [];
  const ai = resolveBotAi(
    bot({ aiProvider: "gemini", model: "gemini-3-flash-preview" }),
    { settings: SETTINGS, makeProvider: recordingFactory(built) },
  );

  assert.equal(ai.access, "free");
  assert.equal(ai.provider, "openai");
  assert.equal(ai.model, "gpt-6-luna");
  assert.deepEqual(
    built.map((entry) => entry.name),
    ["openai"],
  );
});

test("free mode ignores an orphaned saved key and still has no fallback", () => {
  const built: Built[] = [];
  resolveBotAi(
    bot({
      aiAccess: "free",
      apiKey: encryptSecret("agency-openai-key"),
      apiKeyProvider: "openai",
    }),
    {
      settings: { ...SETTINGS, openaiKey: null },
      makeProvider: recordingFactory(built),
    },
  );

  // No platform key is fine: the single OpenAI provider reports it when used.
  assert.deepEqual(
    built.map((entry) => entry.name),
    ["openai"],
  );
  assert.equal(built[0].options.apiKey, undefined);
});

test("an own OpenAI key is decrypted and used with no fallback", () => {
  const built: Built[] = [];
  const ai = resolveBotAi(
    bot({
      aiAccess: "openai",
      apiKey: encryptSecret("agency-openai-key"),
      apiKeyProvider: "openai",
    }),
    { settings: SETTINGS, makeProvider: recordingFactory(built) },
  );

  assert.equal(ai.access, "openai");
  assert.equal(ai.usesOwnKey, true);
  assert.equal(built.length, 1);
  assert.equal(built[0].name, "openai");
  assert.equal(built[0].options.model, "gpt-6-luna");
  assert.equal(built[0].options.apiKey, "agency-openai-key");
  assert.equal(ai.service.providers.length, 1);
});

test("an own Gemini key uses Gemini Flash-Lite with no fallback", () => {
  const built: Built[] = [];
  const ai = resolveBotAi(
    bot({
      aiAccess: "gemini",
      apiKey: encryptSecret("agency-gemini-key"),
      apiKeyProvider: "gemini",
    }),
    { settings: SETTINGS, makeProvider: recordingFactory(built) },
  );

  assert.equal(ai.access, "gemini");
  assert.equal(ai.provider, "gemini");
  assert.equal(ai.model, "gemini-3.5-flash-lite");
  assert.equal(ai.modelLabel, "Gemini Flash-Lite");
  assert.equal(ai.usesOwnKey, true);
  assert.equal(built.length, 1);
  assert.equal(built[0].name, "gemini");
  assert.equal(built[0].options.apiKey, "agency-gemini-key");
});

test("an own-key option without a saved key fails instead of using a platform key", async () => {
  const built: Built[] = [];
  const ai = resolveBotAi(bot({ aiAccess: "openai" }), {
    settings: SETTINGS,
    makeProvider: recordingFactory(built),
  });

  assert.equal(ai.usesOwnKey, true);
  assert.equal(built.length, 0);
  await assert.rejects(
    ai.service.chat({ systemInstruction: "", history: [] }),
    /No API key is saved/i,
  );
});

test("an own-key failure is reported and never retried on another provider", async () => {
  const failures: string[] = [];
  const ai = resolveBotAi(
    bot({
      aiAccess: "openai",
      apiKey: encryptSecret("agency-openai-key"),
      apiKeyProvider: "openai",
    }),
    {
      settings: SETTINGS,
      makeProvider: (name, options) => ({
        ...fakeProvider(name, options),
        async chat() {
          throw Object.assign(new Error("quota"), { status: 429 });
        },
      }),
      onOwnKeyError: (failure) => failures.push(failure.provider),
    },
  );

  assert.equal(ai.usesOwnKey, true);
  assert.equal(ai.service.providers.length, 1);
  await assert.rejects(
    ai.service.chat({ systemInstruction: "", history: [] }),
    /quota/,
  );
  assert.deepEqual(failures, ["openai"]);
});

test("a key saved for another provider is never sent to the selected one", async () => {
  const built: Built[] = [];
  const ai = resolveBotAi(
    bot({
      aiAccess: "gemini",
      apiKey: encryptSecret("agency-openai-key"),
      apiKeyProvider: "openai",
    }),
    { settings: SETTINGS, makeProvider: recordingFactory(built) },
  );

  assert.equal(ai.usesOwnKey, true);
  assert.equal(built.length, 0);
  await assert.rejects(
    ai.service.chat({ systemInstruction: "", history: [] }),
    /belongs to OpenAI/i,
  );
});

test("legacy rows with a saved key keep their own-key provider", () => {
  const built: Built[] = [];
  const ai = resolveBotAi(
    bot({
      aiProvider: "gemini",
      model: "gemini-3-flash-preview",
      apiKey: encryptSecret("agency-gemini-key"),
      apiKeyProvider: "gemini",
    }),
    { settings: SETTINGS, makeProvider: recordingFactory(built) },
  );

  assert.equal(ai.access, "gemini");
  assert.equal(ai.provider, "gemini");
  assert.equal(ai.model, "gemini-3.5-flash-lite");
  assert.equal(built[0].options.apiKey, "agency-gemini-key");
});

test("a key that cannot be decrypted fails instead of using the platform key", async () => {
  const encrypted = encryptSecret("agency-key");
  const previous = process.env.ENCRYPTION_KEY;
  process.env.ENCRYPTION_KEY = "d".repeat(64);

  try {
    const failures: string[] = [];
    const built: Built[] = [];
    const ai = resolveBotAi(
      bot({
        aiAccess: "gemini",
        apiKey: encrypted,
        apiKeyProvider: "gemini",
      }),
      {
        settings: SETTINGS,
        makeProvider: recordingFactory(built),
        onOwnKeyError: (failure) => failures.push(failure.provider),
      },
    );

    assert.equal(ai.usesOwnKey, true);
    assert.equal(built.length, 0);
    await assert.rejects(
      ai.service.chat({ systemInstruction: "", history: [] }),
      /cannot be decrypted/i,
    );
    assert.deepEqual(failures, ["gemini"]);
  } finally {
    process.env.ENCRYPTION_KEY = previous;
  }
});

test("failure descriptions are clear and never contain the key", () => {
  assert.match(
    describeAiFailure({
      provider: "openai",
      operation: "chat",
      error: Object.assign(new Error("Incorrect API key provided: sk-abc***"), {
        status: 401,
      }),
    }),
    /rejected this chatbot's saved API key/,
  );
  assert.match(
    describeAiFailure({
      provider: "gemini",
      operation: "routeIntent",
      error: Object.assign(new Error("quota"), { status: 429 }),
    }),
    /quota/,
  );
});

test("validation succeeds with a cheap call and rejects bad keys", async () => {
  const calls: Built[] = [];
  const ok = await validateProviderKey(
    { provider: "openai", model: "gpt-6-luna", apiKey: "sk-good" },
    (name, options) => {
      calls.push({ name, options });
      return fakeProvider(name, options);
    },
  );

  assert.deepEqual(ok, { ok: true });
  assert.equal(calls[0].options.apiKey, "sk-good");
  assert.equal(calls[0].options.model, "gpt-6-luna");

  for (const [status, pattern] of [
    [401, /rejected by OpenAI/],
    [404, /does not offer the model/],
  ] as const) {
    const result = await validateProviderKey(
      { provider: "openai", model: "gpt-6-luna", apiKey: "sk-bad" },
      (name, options) => ({
        ...fakeProvider(name, options),
        async checkCredentials() {
          throw Object.assign(new Error("nope"), { status });
        },
      }),
    );
    assert.equal(result.ok, false);
    if (!result.ok) assert.match(result.error, pattern);
  }

  // A 429 proves the key was accepted: save it and let the runtime alert.
  const limited = await validateProviderKey(
    { provider: "zai", model: "glm-4.7-flash", apiKey: "zai-key" },
    (name, options) => ({
      ...fakeProvider(name, options),
      async checkCredentials() {
        throw Object.assign(new Error("quota"), { status: 429 });
      },
    }),
  );
  assert.deepEqual(limited, { ok: true });
});

test("validation reports network failures without leaking secrets", async () => {
  const result = await validateProviderKey(
    { provider: "gemini", model: "gemini-3-flash-preview", apiKey: "AIza-secret" },
    (name, options) => ({
      ...fakeProvider(name, options),
      async checkCredentials() {
        throw new TypeError("fetch failed");
      },
    }),
  );

  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.match(result.error, /Could not reach Google Gemini/);
    assert.doesNotMatch(result.error, /AIza-secret/);
  }
});
