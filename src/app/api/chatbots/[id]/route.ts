import { after, NextResponse } from "next/server";

import {
  validateProviderKey,
} from "@/lib/ai/bot";
import {
  aiAccessOption,
  isAiAccess,
  providerLabel,
  resolveAiAccess,
  selectionForAccess,
  type AiAccess,
} from "@/lib/ai/models";
import { apiUser, jsonError } from "@/lib/auth-guard";
import { CHATBOT_SELECT, toChatbotRow } from "@/lib/chatbots";
import { db } from "@/lib/db";
import { deleteBotUploads } from "@/lib/flows/uploads";
import { processBotKnowledgeFiles } from "@/lib/knowledge/process";
import { encryptSecret } from "@/lib/secrets";
import {
  chatbotConfigSchema,
  chatbotSchema,
  firstIssue,
} from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** Admin: any chatbot. Agency: only its own. Anything else is a 404. */
async function findVisibleChatbot(
  user: { id: string; role: "admin" | "agency" },
  id: string,
) {
  if (user.role === "admin") {
    return db.bot.findUnique({ where: { id }, select: CHATBOT_SELECT });
  }

  return db.bot.findFirst({
    where: { id, agencyId: user.id },
    select: CHATBOT_SELECT,
  });
}

/**
 * Edits a chatbot. Sends either the short form (name/description/owner) or the
 * full settings payload (which includes `welcomeMessage`).
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const existing = await findVisibleChatbot(auth.user, id);
  if (!existing) return jsonError("Chatbot not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const isSettings =
    typeof body === "object" && body !== null && "welcomeMessage" in body;

  if (isSettings) {
    const parsed = chatbotConfigSchema.safeParse(body);
    if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);
    const data = parsed.data;

    const access: AiAccess = isAiAccess(data.aiAccess)
      ? data.aiAccess
      : isAiAccess(existing.aiAccess)
        ? existing.aiAccess
        : resolveAiAccess(
            existing.aiAccess,
            existing.apiKeyProvider,
            Boolean(existing.apiKey),
          );

    const selection = selectionForAccess(access);
    const provider = selection.provider;
    const model = selection.model;
    const option = aiAccessOption(access);

    let apiKey: string | null | undefined;
    let apiKeyProvider: string | null | undefined;

    if (access === "free") {
      // Free mode always uses the platform OpenAI key; no agency key stays.
      apiKey = null;
      apiKeyProvider = null;
    } else if (data.apiKey) {
      // Cheap generation call: only a key that works for this provider and
      // model is encrypted and saved.
      const validation = await validateProviderKey({
        provider,
        model,
        apiKey: data.apiKey,
      });
      if (!validation.ok) return jsonError(validation.error, 400);

      try {
        apiKey = encryptSecret(data.apiKey);
      } catch {
        return jsonError(
          "ENCRYPTION_KEY is not configured on the server, so the API key cannot be stored securely.",
          500,
        );
      }
      apiKeyProvider = provider;
    } else if (
      !(existing.apiKey && existing.apiKeyProvider === provider)
    ) {
      // An own-key option requires a key; blank only keeps an existing key of
      // the exact same provider.
      const label = option.keyLabel ?? providerLabel(provider);
      return jsonError(`Enter your ${label} API key to use this option.`, 400);
    }

    const choiceChanged =
      access !== existing.aiAccess ||
      provider !== existing.aiProvider ||
      model !== existing.model;

    const chatbot = await db.bot.update({
      where: { id: existing.id },
      data: {
        name: data.name,
        welcomeMessage: data.welcomeMessage,
        language: data.language,
        dialect: data.dialect ? data.dialect : null,
        aiAccess: access,
        aiProvider: provider,
        model,
        // A blank key keeps the stored one; the secret is never sent back.
        ...(apiKey !== undefined
          ? { apiKey, apiKeyProvider: apiKeyProvider ?? null }
          : {}),
        ...(data.apiKey || choiceChanged
          ? { lastAiError: null, lastAiErrorAt: null }
          : {}),
        instructions: data.instructions || null,
        fallbackMessage: data.fallbackMessage,
        temperature: data.temperature,
        maxOutputTokens: data.maxOutputTokens,
        messageHistoryLength: data.messageHistoryLength,
        ...(data.active !== undefined ? { active: data.active } : {}),
      },
      select: CHATBOT_SELECT,
    });

    // Changing the AI provider or saving a new key invalidates every Knowledge
    // Base embedding; re-index all files automatically in the background.
    const providerOrKeyChanged =
      existing.aiAccess !== access ||
      existing.aiProvider !== provider ||
      Boolean(data.apiKey);
    if (providerOrKeyChanged && access !== "free") {
      const kbFileCount = await db.knowledgeFile.count({
        where: { botId: existing.id },
      });
      if (kbFileCount > 0) {
        await db.knowledgeFile.updateMany({
          where: { botId: existing.id },
          data: { status: "processing", error: null, processedAt: null },
        });
        after(() => processBotKnowledgeFiles(existing.id));
      }
    }

    return NextResponse.json({ ok: true, chatbot: toChatbotRow(chatbot) });
  }

  const parsed = chatbotSchema.safeParse(body);
  if (!parsed.success) return jsonError(firstIssue(parsed.error), 400);

  let agencyId = existing.agencyId;

  if (auth.user.role === "admin" && parsed.data.agencyId) {
    const agency = await db.user.findFirst({
      where: { id: parsed.data.agencyId, role: "agency" },
      select: { id: true },
    });
    if (!agency) return jsonError("That user does not exist.", 400);
    agencyId = agency.id;
  }

  const chatbot = await db.bot.update({
    where: { id: existing.id },
    data: {
      name: parsed.data.name,
      systemPrompt: parsed.data.description || null,
      agencyId,
    },
    select: CHATBOT_SELECT,
  });

  return NextResponse.json({ ok: true, chatbot: toChatbotRow(chatbot) });
}

/** Deletes the chatbot and its dependants (schema cascades). */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin", "agency");
  if (auth.error) return auth.error;

  const { id } = await params;
  const existing = await findVisibleChatbot(auth.user, id);
  if (!existing) return jsonError("Chatbot not found", 404);

  await db.bot.delete({ where: { id: existing.id } });

  try {
    await deleteBotUploads(existing.id);
  } catch (error) {
    // The bot is already gone; an orphan folder must not fail the request.
    console.error(
      "[chatbots] Could not delete uploads:",
      error instanceof Error ? error.message : "unknown error",
    );
  }

  return NextResponse.json({ ok: true, deleted: existing.name });
}
