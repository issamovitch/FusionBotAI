/**
 * Turns a bot's saved AI settings into a ready-to-use AI service.
 *
 * Per bot:
 * - the access option is the source of truth: `free` uses the platform OpenAI
 *   key with GPT-6 Luna; `openai` / `gemini` / `zai` use the agency's own key;
 * - the model always comes from the dashboard catalog (`AI_MODEL_GROUPS`);
 * - a free bot never falls back to Gemini;
 * - an own-key bot never falls back to a platform key, so a rejected key is
 *   surfaced in the dashboard and the visitor gets the fallback message.
 */

import { aiSettings, type AiSettings } from "@/lib/ai/config";
import { createProvider, type ProviderOptions } from "@/lib/ai/factory";
import {
  isAiProvider,
  providerLabel,
  resolveAiAccess,
  selectionForAccess,
  type AiAccess,
} from "@/lib/ai/models";
import {
  createAiService,
  logProviderFailure,
  type AiProviderFailure,
  type AiService,
} from "@/lib/ai/service";
import type {
  AiProvider,
  AiProviderName,
} from "@/lib/ai/types";
import { AiConfigurationError } from "@/lib/ai/types";
import { decryptSecret } from "@/lib/secrets";

export type BotAiRecord = {
  aiAccess?: string | null;
  aiProvider?: string | null;
  model?: string | null;
  /** Encrypted with ENCRYPTION_KEY (plaintext from older rows is accepted). */
  apiKey?: string | null;
  apiKeyProvider?: string | null;
};

export type BotAi = {
  service: AiService;
  /** Access option used for this bot. */
  access: AiAccess;
  /** Primary provider that answers when nothing fails. */
  provider: AiProviderName;
  model: string;
  modelLabel: string;
  /** True when the agency's own key is in use (no platform fallback). */
  usesOwnKey: boolean;
};

export type ResolveBotAiOptions = {
  settings?: AiSettings;
  /** Called only for failures of the agency's own key. */
  onOwnKeyError?: (failure: AiProviderFailure) => void;
  /** Injectable for tests. */
  makeProvider?: (name: AiProviderName, options: ProviderOptions) => AiProvider;
};

function brokenProvider(
  name: AiProviderName,
  model: string,
  message: string,
): AiProvider {
  const broken = (): never => {
    throw new AiConfigurationError(message);
  };
  return {
    name,
    model,
    chat: broken,
    routeIntent: broken,
    checkTopicChange: broken,
    checkCredentials: broken,
    embeddings: broken,
  };
}

export function resolveBotAi(
  bot: BotAiRecord,
  options: ResolveBotAiOptions = {},
): BotAi {
  const settings = options.settings ?? aiSettings();
  const makeProvider = options.makeProvider ?? createProvider;

  const access = resolveAiAccess(
    bot.aiAccess,
    bot.apiKeyProvider,
    Boolean(bot.apiKey),
  );
  const selection = selectionForAccess(access);
  const provider = selection.provider;
  const model = selection.model;

  let ownKey: string | null = null;
  let keyBroken = false;
  if (bot.apiKey) {
    try {
      ownKey = decryptSecret(bot.apiKey);
    } catch {
      // Never silently fall back to a platform key when the agency saved one.
      keyBroken = true;
    }
  }

  // The stored key belongs to a provider: never send it to the other one.
  const keyProvider = isAiProvider(bot.apiKeyProvider)
    ? bot.apiKeyProvider
    : ownKey
      ? provider
      : null;
  const ownKeyMode = access !== "free";
  const keyMatches = Boolean(ownKey && keyProvider === provider);

  let providers: AiProvider[];

  if (ownKeyMode) {
    if (keyBroken) {
      providers = [
        brokenProvider(
          provider,
          model,
          "The saved API key cannot be decrypted with the current ENCRYPTION_KEY. Save the key again in Configurations.",
        ),
      ];
    } else if (!ownKey) {
      providers = [
        brokenProvider(
          provider,
          model,
          "No API key is saved for this chatbot. Add your own key in Configurations.",
        ),
      ];
    } else if (!keyMatches) {
      providers = [
        brokenProvider(
          provider,
          model,
          `The saved API key belongs to ${providerLabel(
            keyProvider ?? provider,
          )}. Enter a ${providerLabel(provider)} key in Configurations.`,
        ),
      ];
    } else {
      providers = [makeProvider(provider, { model, apiKey: ownKey })];
    }
  } else {
    // Free mode: the platform OpenAI key only. Never fall back to Gemini.
    providers = [
      makeProvider("openai", {
        model,
        ...(settings.openaiKey ? { apiKey: settings.openaiKey } : {}),
      }),
    ];
  }

  const service = createAiService({
    providers,
    onProviderError: (failure) => {
      logProviderFailure(failure);
      if (ownKeyMode) options.onOwnKeyError?.(failure);
    },
  });

  return {
    service,
    access,
    provider,
    model,
    modelLabel: selection.label,
    usesOwnKey: ownKeyMode,
  };
}

/** Short, secret-free message shown in the dashboard after an own-key failure. */
export function describeAiFailure(failure: AiProviderFailure): string {
  const label = providerLabel(failure.provider);
  const status =
    failure.error &&
    typeof failure.error === "object" &&
    "status" in failure.error &&
    typeof (failure.error as { status?: unknown }).status === "number"
      ? (failure.error as { status: number }).status
      : null;

  if (status === 401 || status === 403) {
    return `${label} rejected this chatbot's saved API key (${status}). Enter a valid ${label} key in Configurations.`;
  }
  if (status === 429) {
    return `${label} quota or rate limit reached for this chatbot's API key (429). The key was accepted but is temporarily unusable.`;
  }
  if (status === 404) {
    return `${label} could not find the selected model with this key (404). Choose another model or update the key.`;
  }
  if (status !== null && status >= 500) {
    return `${label} is having problems (${status}). The saved key was not changed; retry in a moment.`;
  }

  const message =
    failure.error instanceof Error ? failure.error.message : String(failure.error);
  return `${label} request failed (${failure.operation}). Check the saved key and model in Configurations. ${message
    .slice(0, 180)
    .replace(/sk-[A-Za-z0-9_*-]{4,}/g, "sk-***")
    .replace(/AIza[0-9A-Za-z_-]{10,}/g, "AIza***")}`;
}

// ---------------------------------------------------------------------------
// API-key validation (cheap test call on save)
// ---------------------------------------------------------------------------

export type CredentialValidation =
  | { ok: true }
  | { ok: false; error: string };

/** HTTP status an SDK error carries, or null when it has none. */
function errorStatus(error: unknown): number | null {
  const status =
    error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : null;
  return typeof status === "number" ? status : null;
}

function credentialErrorMessage(
  error: unknown,
  provider: AiProviderName,
  model: string,
): string {
  const label = providerLabel(provider);
  const status = errorStatus(error);

  if (status === 401 || status === 403) {
    return `That API key was rejected by ${label} (${status}). Check that it belongs to ${label}.`;
  }
  if (status === 404) {
    return `${label} does not offer the model "${model}" for this key. Choose another model.`;
  }
  if (status === 400) {
    return `${label} rejected the test request (400). Check the key and the selected model.`;
  }

  const message = error instanceof Error ? error.message : "";
  if (
    error instanceof TypeError ||
    /timeout|timed out|abort|fetch failed|network/i.test(
      `${error instanceof Error ? error.name : ""} ${message}`,
    )
  ) {
    return `Could not reach ${label} to validate the key. Check your connection and try again.`;
  }

  return `Could not validate this ${label} key. Check it and try again.${
    message ? ` (${message.slice(0, 160)})` : ""
  }`;
}

/**
 * Sends the smallest useful generation request to prove the key and model.
 * The caller only stores the key after this succeeds.
 *
 * A 429 (quota/rate limit) counts as a pass: it proves the key was accepted,
 * and some providers (Z.ai) never report remaining quota and answer 429 for a
 * valid free key. Blocking the save there would lock the user out of a working
 * key; runtime failures already alert the owner and use the fallback message.
 */
export async function validateProviderKey(
  {
    provider,
    model,
    apiKey,
  }: { provider: AiProviderName; model: string; apiKey: string },
  makeProvider: (
    name: AiProviderName,
    options: ProviderOptions,
  ) => AiProvider = createProvider,
): Promise<CredentialValidation> {
  try {
    await makeProvider(provider, { model, apiKey }).checkCredentials();
    return { ok: true };
  } catch (error) {
    if (errorStatus(error) === 429) return { ok: true };
    return {
      ok: false,
      error: credentialErrorMessage(error, provider, model),
    };
  }
}
