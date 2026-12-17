/**
 * Knowledge Base access check.
 *
 * Keep this as the single place that decides whether a bot may use the
 * Knowledge Base. For now it requires the agency's own AI key, so bots on
 * "Free (included)" cannot use it; plan limits can be added here later.
 */

import { isAiProvider, providerLabel, resolveAiAccess } from "@/lib/ai/models";

export type KnowledgeBaseBot = {
  aiAccess?: string | null;
  aiProvider?: string | null;
  apiKey?: string | null;
  apiKeyProvider?: string | null;
  /** Available for plan gating later. */
  agency?: { plan?: string | null } | null;
};

export type KnowledgeBaseAccessResult =
  | { allowed: true; reason: "ok"; message: null }
  | {
      allowed: false;
      reason: "own_key_required" | "key_missing" | "key_mismatch" | "plan_limit";
      message: string;
    };

export class KnowledgeBaseAccessError extends Error {
  reason: Exclude<KnowledgeBaseAccessResult["reason"], "ok">;

  constructor(result: Extract<KnowledgeBaseAccessResult, { allowed: false }>) {
    super(result.message);
    this.name = "KnowledgeBaseAccessError";
    this.reason = result.reason;
  }
}

export function knowledgeBaseAccess(
  bot: KnowledgeBaseBot,
): KnowledgeBaseAccessResult {
  const access = resolveAiAccess(
    bot.aiAccess,
    bot.apiKeyProvider,
    Boolean(bot.apiKey),
  );

  // Plan limits belong here, before the own-key check, once plans are defined.
  if (access === "free") {
    return {
      allowed: false,
      reason: "own_key_required",
      message:
        "The Knowledge Base requires your own AI key. Choose an own-key option in Configurations to use it.",
    };
  }

  if (!isAiProvider(access)) {
    return {
      allowed: false,
      reason: "own_key_required",
      message:
        "The Knowledge Base requires your own AI key. Choose an own-key option in Configurations to use it.",
    };
  }

  if (!bot.apiKey) {
    return {
      allowed: false,
      reason: "key_missing",
      message:
        "Add your own AI key in Configurations to use the Knowledge Base.",
    };
  }

  if (
    bot.apiKeyProvider &&
    isAiProvider(bot.apiKeyProvider) &&
    bot.apiKeyProvider !== access
  ) {
    return {
      allowed: false,
      reason: "key_mismatch",
      message: `Your saved API key belongs to ${providerLabel(
        bot.apiKeyProvider,
      )}, but this chatbot is set to ${providerLabel(
        access,
      )}. Update the key in Configurations.`,
    };
  }

  return { allowed: true, reason: "ok", message: null };
}
