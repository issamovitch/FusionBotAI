import assert from "node:assert/strict";
import test from "node:test";

import {
  createAiService,
  type AiProviderFailure,
} from "@/lib/ai/service";
import type { AiProvider, AiProviderName } from "@/lib/ai/types";

function httpError(status: number, message: string): Error {
  return Object.assign(new Error(message), { status });
}

function provider(
  name: AiProviderName,
  overrides: Partial<AiProvider> = {},
): AiProvider {
  return {
    name,
    model: `model-${name}`,
    async chat() {
      return {
        text: `reply from ${name}`,
        tokensIn: 3,
        tokensOut: 2,
      };
    },
    async route() {
      return null;
    },
    async checkCredentials() {},
    async embeddings(texts: string[]) {
      return texts.map(() => [0.1, 0.2, 0.3]);
    },
    ...overrides,
  };
}

test("falls back to the second provider on quota errors", async () => {
  const failures: AiProviderFailure[] = [];
  const secondaryCalls: string[] = [];

  const service = createAiService({
    providers: [
      provider("gemini", {
        async chat() {
          throw httpError(429, "quota exceeded");
        },
      }),
      provider("openai", {
        async chat() {
          secondaryCalls.push("openai");
          return {
            text: "reply from openai",
            tokensIn: 5,
            tokensOut: 4,
          };
        },
      }),
    ],
    onProviderError: (failure) => failures.push(failure),
  });

  const reply = await service.chat({
    systemInstruction: "",
    history: [{ role: "user", content: "hi" }],
  });

  assert.deepEqual(reply, {
    text: "reply from openai",
    tokensIn: 5,
    tokensOut: 4,
    provider: "openai",
    model: "model-openai",
  });
  assert.deepEqual(secondaryCalls, ["openai"]);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].provider, "gemini");
  assert.equal(failures[0].operation, "chat");
});

test("falls back on timeouts and network failures", async () => {
  for (const error of [
    Object.assign(new Error("request timed out"), { name: "TimeoutError" }),
    new TypeError("fetch failed"),
  ]) {
    let secondaryCalled = false;
    const service = createAiService({
      providers: [
        provider("gemini", {
          async chat() {
            throw error;
          },
        }),
        provider("openai", {
          async chat() {
            secondaryCalled = true;
            return { text: "from openai", tokensIn: 1, tokensOut: 1 };
          },
        }),
      ],
      onProviderError: () => undefined,
    });

    const reply = await service.chat({
      systemInstruction: "",
      history: [],
    });

    assert.equal(secondaryCalled, true);
    assert.equal(reply.text, "from openai");
  }
});

test("does not fall back on validation or programming errors", async () => {
  let secondaryCalled = false;

  const service = createAiService({
    providers: [
      provider("gemini", {
        async chat() {
          throw httpError(400, "bad request");
        },
      }),
      provider("openai", {
        async chat() {
          secondaryCalled = true;
          return { text: "should not happen", tokensIn: 0, tokensOut: 0 };
        },
      }),
    ],
    onProviderError: () => undefined,
  });

  await assert.rejects(
    service.chat({ systemInstruction: "", history: [] }),
    /bad request/,
  );
  assert.equal(secondaryCalled, false);
});

test("surfaces the primary error when both providers fail", async () => {
  const failures: AiProviderFailure[] = [];

  const service = createAiService({
    providers: [
      provider("gemini", {
        async chat() {
          throw httpError(429, "gemini quota");
        },
      }),
      provider("openai", {
        async chat() {
          throw httpError(500, "openai down");
        },
      }),
    ],
    onProviderError: (failure) => failures.push(failure),
  });

  await assert.rejects(
    service.chat({ systemInstruction: "", history: [] }),
    /gemini quota/,
  );

  assert.deepEqual(
    failures.map((failure) => failure.provider),
    ["gemini", "openai"],
  );
  assert.deepEqual(
    failures.map((failure) => failure.operation),
    ["chat", "chat"],
  );
});

test("embeddings stay on the fixed embedding path and never switch", async () => {
  let secondaryCalled = false;
  let received: string[] = [];

  const service = createAiService({
    providers: [
      provider("gemini", {
        async embeddings(texts) {
          received = texts;
          return [[1, 2]];
        },
      }),
      provider("openai", {
        async embeddings() {
          secondaryCalled = true;
          return [[3, 4]];
        },
      }),
    ],
    onProviderError: () => undefined,
  });

  assert.deepEqual(await service.embeddings(["hello"]), [[1, 2]]);
  assert.deepEqual(received, ["hello"]);
  assert.equal(secondaryCalled, false);

  const failing = createAiService({
    providers: [
      provider("gemini", {
        async embeddings() {
          throw httpError(429, "embedding quota");
        },
      }),
      provider("openai", {
        async embeddings() {
          secondaryCalled = true;
          return [[0]];
        },
      }),
    ],
    onProviderError: () => undefined,
  });

  await assert.rejects(failing.embeddings(["x"]), /embedding quota/);
  assert.equal(secondaryCalled, false);
});
