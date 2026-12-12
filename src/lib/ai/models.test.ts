import assert from "node:assert/strict";
import test from "node:test";

import {
  AI_ACCESS_OPTIONS,
  AI_MODEL_GROUPS,
  DEFAULT_AI_ACCESS,
  DEFAULT_AI_MODEL,
  aiAccessOption,
  aiModelLabel,
  defaultAiSelection,
  findAiModel,
  isAiAccess,
  isAiProvider,
  isSupportedModel,
  modelsForProvider,
  providerLabel,
  resolveAiAccess,
  resolveAiSelection,
  selectionForAccess,
} from "@/lib/ai/models";

test("the catalog offers exactly the cheapest model per provider", () => {
  assert.deepEqual(
    AI_MODEL_GROUPS.map((group) => group.provider),
    ["gemini", "openai", "zai"],
  );

  for (const group of AI_MODEL_GROUPS) {
    assert.equal(group.models.length, 1);
    for (const model of group.models) {
      assert.equal(findAiModel(model.id)?.provider, group.provider);
      assert.equal(model.label.includes("$"), false);
    }
  }

  assert.deepEqual(
    AI_MODEL_GROUPS.flatMap((group) =>
      group.models.map((model) => [model.id, model.label]),
    ),
    [
      ["gemini-3.5-flash-lite", "Gemini Flash-Lite"],
      ["gpt-6-luna", "OpenAI GPT-6 Luna"],
      ["glm-4.7-flash", "GLM Flash"],
    ],
  );
});

test("model lookup keeps the provider", () => {
  assert.equal(findAiModel("gemini-3.5-flash-lite")?.provider, "gemini");
  assert.equal(findAiModel("gpt-6-luna")?.provider, "openai");
  assert.equal(findAiModel("gemini-3-flash-preview"), null);
  assert.equal(findAiModel("gemini-3-pro-preview"), null);
  assert.equal(findAiModel("does-not-exist"), null);
  assert.equal(findAiModel(null), null);
});

test("supported-model checks include the provider when given", () => {
  assert.equal(isSupportedModel("gpt-6-luna"), true);
  assert.equal(isSupportedModel("gpt-6-luna", "openai"), true);
  assert.equal(isSupportedModel("gpt-6-luna", "gemini"), false);
  assert.equal(isSupportedModel("gemini-3.5-flash-lite", "gemini"), true);
  assert.equal(isSupportedModel("gemini-3.5-flash"), false);
  assert.equal(isSupportedModel(""), false);
});

test("labels and per-provider lists are available to the UI", () => {
  assert.equal(aiModelLabel("gpt-6-luna"), "OpenAI GPT-6 Luna");
  assert.equal(aiModelLabel("gemini-3.5-flash-lite"), "Gemini Flash-Lite");
  assert.equal(aiModelLabel("glm-4.7-flash"), "GLM Flash");
  assert.equal(aiModelLabel("unknown-model"), "unknown-model");
  assert.equal(aiModelLabel(null), null);
  assert.equal(providerLabel("gemini"), "Google Gemini");
  assert.equal(providerLabel("openai"), "OpenAI");
  assert.equal(providerLabel("zai"), "Z.ai");

  assert.deepEqual(
    modelsForProvider("openai").map((model) => model.id),
    ["gpt-6-luna"],
  );
  assert.deepEqual(
    modelsForProvider("gemini").map((model) => model.id),
    ["gemini-3.5-flash-lite"],
  );
  assert.deepEqual(
    modelsForProvider("zai").map((model) => model.id),
    ["glm-4.7-flash"],
  );
});

test("new bots default to the cheapest model overall", () => {
  assert.equal(DEFAULT_AI_MODEL, "gpt-6-luna");
  assert.deepEqual(defaultAiSelection(), {
    provider: "openai",
    model: "gpt-6-luna",
    label: "OpenAI GPT-6 Luna",
  });
});

test("stored selections are mapped onto the current catalog", () => {
  assert.deepEqual(resolveAiSelection("openai", "gpt-6-luna"), {
    provider: "openai",
    model: "gpt-6-luna",
    label: "OpenAI GPT-6 Luna",
  });
  assert.deepEqual(resolveAiSelection("gemini", "gemini-3.5-flash-lite"), {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    label: "Gemini Flash-Lite",
  });

  // Removed model: keep the provider, move to its remaining model.
  assert.deepEqual(resolveAiSelection("gemini", "gemini-3-pro-preview"), {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    label: "Gemini Flash-Lite",
  });
  assert.deepEqual(resolveAiSelection("openai", "gpt-6.1-terra"), {
    provider: "openai",
    model: "gpt-6-luna",
    label: "OpenAI GPT-6 Luna",
  });

  // Foreign model: never send a Gemini id to OpenAI.
  assert.deepEqual(resolveAiSelection("openai", "gemini-3.5-flash-lite"), {
    provider: "openai",
    model: "gpt-6-luna",
    label: "OpenAI GPT-6 Luna",
  });

  // Legacy rows without a provider get the overall cheapest model.
  assert.deepEqual(resolveAiSelection(null, null), defaultAiSelection());
  assert.deepEqual(resolveAiSelection("", "gemini-3-flash-preview"), defaultAiSelection());
  assert.deepEqual(resolveAiSelection("anthropic", "claude"), defaultAiSelection());
});

test("only the supported providers are accepted", () => {
  assert.equal(isAiProvider("gemini"), true);
  assert.equal(isAiProvider("openai"), true);
  assert.equal(isAiProvider("zai"), true);
  assert.equal(isAiProvider(""), false);
  assert.equal(isAiProvider("anthropic"), false);
  assert.equal(isAiProvider(null), false);
});

test("the access dropdown has the four options in order", () => {
  assert.deepEqual(
    AI_ACCESS_OPTIONS.map((option) => option.label),
    [
      "Free (included)",
      "OpenAI GPT-6 Luna (your key)",
      "Gemini Flash-Lite (your key)",
      "GLM Flash (your key, free)",
    ],
  );
  assert.deepEqual(
    AI_ACCESS_OPTIONS.map((option) => option.value),
    ["free", "openai", "gemini", "zai"],
  );
  assert.equal(AI_ACCESS_OPTIONS[0].ownKey, false);
  assert.equal(AI_ACCESS_OPTIONS[0].model, "gpt-6-luna");
  assert.equal(AI_ACCESS_OPTIONS[1].ownKey, true);
  assert.equal(AI_ACCESS_OPTIONS[2].ownKey, true);
  assert.equal(AI_ACCESS_OPTIONS[3].ownKey, true);
  assert.equal(AI_ACCESS_OPTIONS[3].model, "glm-4.7-flash");
  assert.equal(DEFAULT_AI_ACCESS, "free");

  for (const option of AI_ACCESS_OPTIONS) {
    assert.equal(findAiModel(option.model)?.provider, option.provider);
  }
});

test("access options resolve to their catalog provider and model", () => {
  assert.deepEqual(selectionForAccess("free"), defaultAiSelection());
  assert.deepEqual(selectionForAccess("openai"), {
    provider: "openai",
    model: "gpt-6-luna",
    label: "OpenAI GPT-6 Luna",
  });
  assert.deepEqual(selectionForAccess("gemini"), {
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    label: "Gemini Flash-Lite",
  });
  assert.deepEqual(selectionForAccess("zai"), {
    provider: "zai",
    model: "glm-4.7-flash",
    label: "GLM Flash",
  });

  assert.equal(aiAccessOption("gemini").keyLabel, "Google");
  assert.equal(aiAccessOption("openai").keyLabel, "OpenAI");
  assert.equal(aiAccessOption("zai").keyLabel, "Z.ai");
});

test("stored access values self-heal to free or the saved key provider", () => {
  assert.equal(resolveAiAccess("free"), "free");
  assert.equal(resolveAiAccess("openai"), "openai");
  assert.equal(resolveAiAccess("gemini"), "gemini");
  assert.equal(resolveAiAccess("zai"), "zai");

  // Legacy rows: a saved key keeps its provider, otherwise free.
  assert.equal(resolveAiAccess(null, "gemini", true), "gemini");
  assert.equal(resolveAiAccess("", "openai", true), "openai");
  assert.equal(resolveAiAccess(null, "zai", true), "zai");
  assert.equal(resolveAiAccess(null, "gemini", false), "free");
  assert.equal(resolveAiAccess("anthropic", "anthropic", false), "free");
  assert.equal(resolveAiAccess(undefined, undefined, true), "free");

  assert.equal(isAiAccess("free"), true);
  assert.equal(isAiAccess("openai"), true);
  assert.equal(isAiAccess("gemini"), true);
  assert.equal(isAiAccess("zai"), true);
  assert.equal(isAiAccess(""), false);
  assert.equal(isAiAccess(null), false);
});
