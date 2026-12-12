/**
 * The chat models the dashboard offers, grouped by provider.
 *
 * This is the single place to change the offering: the Configurations
 * dropdown, the bot defaults, the API validation and the model labels all read
 * from here. Keep one entry per provider — the cheapest model that currently
 * supports function calling.
 *
 * Checked on 2026-12-12 against the official pricing pages:
 *
 * Gemini — https://ai.google.dev/gemini-api/docs/pricing
 *   `gemini-3.5-flash-lite`: $0.30 / 1M input, $2.50 / 1M output (standard).
 *   Newest stable Flash-Lite with a shutdown date still unannounced.
 *   (`gemini-3.1-flash-lite` is older and scheduled to shut down on 2027-05-07;
 *   `gemini-2.5-flash-lite` is retired for new usage.)
 *
 * OpenAI — https://developers.openai.com/api/docs/pricing
 *   `gpt-6-luna`: $0.10 / 1M input, $0.50 / 1M output (standard, short context).
 *   Cheapest current model with function calling.
 *
 * Z.ai — https://z.ai (OpenAI Chat Completions compatible endpoint)
 *   `glm-4.7-flash`: free tier for testing, with daily limits and variable
 *   latency. Own-key only: it never uses a platform key.
 *
 * Keep this file dependency-free so the client can import it.
 */

import type { AiProviderName } from "@/lib/ai/types";

export type AiModelOption = {
  /** Provider model id used in API calls and stored on the bot. */
  id: string;
  /** Clean name shown in the dropdown — no prices or technical text. */
  label: string;
};

export type AiModelGroup = {
  provider: AiProviderName;
  label: string;
  models: AiModelOption[];
};

export const AI_MODEL_GROUPS: AiModelGroup[] = [
  {
    provider: "gemini",
    label: "Google Gemini",
    models: [{ id: "gemini-3.5-flash-lite", label: "Gemini Flash-Lite" }],
  },
  {
    provider: "openai",
    label: "OpenAI",
    models: [{ id: "gpt-6-luna", label: "OpenAI GPT-6 Luna" }],
  },
  {
    provider: "zai",
    label: "Z.ai",
    models: [{ id: "glm-4.7-flash", label: "GLM Flash" }],
  },
];

/** Cheapest model overall: every new bot starts here. */
export const DEFAULT_AI_MODEL = "gpt-6-luna";

/**
 * The access options in the Configurations dropdown, in display order.
 *
 * `free` always uses the platform OpenAI key with GPT-6 Luna. The own-key
 * options use the agency's own key and never fall back to a platform key.
 */
export type AiAccess = "free" | "openai" | "gemini" | "zai";

export const DEFAULT_AI_ACCESS: AiAccess = "free";

export type AiAccessOption = {
  value: AiAccess;
  /** Exact label shown in the dropdown. */
  label: string;
  provider: AiProviderName;
  model: string;
  /** True when the user must save an API key for this option. */
  ownKey: boolean;
  /** Short provider name used in helper texts ("OpenAI", "Google"). */
  keyLabel?: string;
  /** Helper text under the API key input. */
  keyHelp?: string;
};

export const AI_ACCESS_OPTIONS: AiAccessOption[] = [
  {
    value: "free",
    label: "Free (included)",
    provider: "openai",
    model: "gpt-6-luna",
    ownKey: false,
  },
  {
    value: "openai",
    label: "OpenAI GPT-6 Luna (your key)",
    provider: "openai",
    model: "gpt-6-luna",
    ownKey: true,
    keyLabel: "OpenAI",
    keyHelp:
      "Your own OpenAI key. Unlimited replies, billed by OpenAI to your account.",
  },
  {
    value: "gemini",
    label: "Gemini Flash-Lite (your key)",
    provider: "gemini",
    model: "gemini-3.5-flash-lite",
    ownKey: true,
    keyLabel: "Google",
    keyHelp:
      "Your own Gemini key. Unlimited replies, billed by Google to your account.",
  },
  {
    value: "zai",
    label: "GLM Flash (your key, free)",
    provider: "zai",
    model: "glm-4.7-flash",
    ownKey: true,
    keyLabel: "Z.ai",
    keyHelp:
      "Free Z.ai key, good for testing while you build your bot. It can be slower and have daily limits. Get a key at z.ai.",
  },
];

export function isAiAccess(value: unknown): value is AiAccess {
  return (
    value === "free" ||
    value === "openai" ||
    value === "gemini" ||
    value === "zai"
  );
}

export function aiAccessOption(access: AiAccess): AiAccessOption {
  return (
    AI_ACCESS_OPTIONS.find((option) => option.value === access) ??
    AI_ACCESS_OPTIONS[0]
  );
}

/**
 * Resolves a stored access value onto the current options.
 *
 * Legacy rows had no `aiAccess`: a saved key keeps its provider, everything
 * else becomes the free option.
 */
export function resolveAiAccess(
  access: unknown,
  provider?: unknown,
  hasSavedKey = false,
): AiAccess {
  if (isAiAccess(access)) return access;
  if (hasSavedKey && isAiProvider(provider)) return provider;
  return DEFAULT_AI_ACCESS;
}

/** Provider/model pair for an access option (always from the catalog). */
export function selectionForAccess(access: AiAccess): AiSelection {
  const option = aiAccessOption(access);
  const model = findAiModel(option.model);
  if (!model || model.provider !== option.provider) {
    throw new Error(
      `The ${access} access option points at a model that is missing from AI_MODEL_GROUPS.`,
    );
  }
  return { provider: option.provider, model: model.id, label: model.label };
}

const MODEL_INDEX = new Map<string, AiModelOption & { provider: AiProviderName }>(
  AI_MODEL_GROUPS.flatMap((group) =>
    group.models.map((model) => [
      model.id,
      { ...model, provider: group.provider },
    ]),
  ),
);

export function findAiModel(
  id: string | null | undefined,
): (AiModelOption & { provider: AiProviderName }) | null {
  if (!id) return null;
  return MODEL_INDEX.get(id) ?? null;
}

export function isSupportedModel(
  id: string | null | undefined,
  provider?: AiProviderName,
): boolean {
  const model = findAiModel(id);
  if (!model) return false;
  return provider ? model.provider === provider : true;
}

export function modelsForProvider(
  provider: AiProviderName,
): AiModelOption[] {
  return (
    AI_MODEL_GROUPS.find((group) => group.provider === provider)?.models ?? []
  );
}

export function providerLabel(provider: AiProviderName): string {
  return (
    AI_MODEL_GROUPS.find((group) => group.provider === provider)?.label ??
    provider
  );
}

/** Human-readable model label, falling back to the raw id. */
export function aiModelLabel(id: string | null | undefined): string | null {
  if (!id) return null;
  return findAiModel(id)?.label ?? id;
}

export function isAiProvider(value: unknown): value is AiProviderName {
  return value === "gemini" || value === "openai" || value === "zai";
}

export type AiSelection = {
  provider: AiProviderName;
  model: string;
  label: string;
};

/** The cheapest model in the catalog: the default for new bots. */
export function defaultAiSelection(): AiSelection {
  const model = findAiModel(DEFAULT_AI_MODEL);
  if (!model) {
    throw new Error(
      `DEFAULT_AI_MODEL "${DEFAULT_AI_MODEL}" is missing from AI_MODEL_GROUPS.`,
    );
  }
  return { provider: model.provider, model: model.id, label: model.label };
}

/**
 * Maps a stored (provider, model) pair onto the current catalog.
 *
 * A bot keeps its provider and moves to that provider's cheapest model when
 * its saved model was removed; a bot without a provider (or with a model from
 * another provider) gets the overall default. This is what makes model
 * removals self-healing for existing rows.
 */
export function resolveAiSelection(
  provider: unknown,
  model: unknown,
): AiSelection {
  if (isAiProvider(provider)) {
    const supported = findAiModel(typeof model === "string" ? model : null);
    if (supported && supported.provider === provider) {
      return {
        provider,
        model: supported.id,
        label: supported.label,
      };
    }

    const cheapest = modelsForProvider(provider)[0];
    if (cheapest) {
      return { provider, model: cheapest.id, label: cheapest.label };
    }
  }

  return defaultAiSelection();
}
