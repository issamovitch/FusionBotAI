import type { Prisma } from "@prisma/client";

import { db } from "@/lib/db";

/** Resolves a chatbot the signed-in user may manage (admin: any, agency: own). */
export async function findOwnedBot(
  user: { id: string; role: "admin" | "agency" },
  id: string,
): Promise<string | null> {
  const bot = await db.bot.findFirst({
    where: user.role === "agency" ? { id, agencyId: user.id } : { id },
    select: { id: true },
  });
  return bot?.id ?? null;
}

/** Shared column set for the chatbots page and its API. */
export const CHATBOT_SELECT = {
  id: true,
  publicId: true,
  agencyId: true,
  name: true,
  systemPrompt: true,
  avatarUrl: true,
  welcomeMessage: true,
  language: true,
  dialect: true,
  model: true,
  apiKey: true,
  instructions: true,
  fallbackMessage: true,
  temperature: true,
  maxOutputTokens: true,
  messageHistoryLength: true,
  status: true,
  createdAt: true,
  agency: { select: { email: true } },
  _count: { select: { leads: true, contacts: true } },
} as const;

type ChatbotRecord = Prisma.BotGetPayload<{ select: typeof CHATBOT_SELECT }>;

export type ChatbotStatus = "queued" | "crawling" | "ready" | "failed";

export type ChatbotRow = {
  id: string;
  publicId: string;
  agencyId: string;
  name: string;
  description: string | null;
  status: ChatbotStatus;
  userEmail: string | null;
  contacts: number;
  createdAt: string;
  avatarUrl: string | null;
  welcomeMessage: string;
  language: string;
  dialect: string | null;
  model: string;
  /** The key itself is never sent to the browser. */
  hasApiKey: boolean;
  instructions: string | null;
  fallbackMessage: string;
  temperature: number;
  maxOutputTokens: number;
  messageHistoryLength: number;
};

export function toChatbotRow(bot: ChatbotRecord): ChatbotRow {
  return {
    id: bot.id,
    publicId: bot.publicId,
    agencyId: bot.agencyId,
    name: bot.name,
    description: bot.systemPrompt,
    status: bot.status,
    userEmail: bot.agency?.email ?? null,
    contacts: bot._count.contacts,
    createdAt: bot.createdAt.toISOString(),
    avatarUrl: bot.avatarUrl ? `/api/widget/${bot.publicId}/logo` : null,
    welcomeMessage: bot.welcomeMessage,
    language: bot.language,
    dialect: bot.dialect,
    model: bot.model,
    hasApiKey: Boolean(bot.apiKey),
    instructions: bot.instructions,
    fallbackMessage: bot.fallbackMessage,
    temperature: bot.temperature,
    maxOutputTokens: bot.maxOutputTokens,
    messageHistoryLength: bot.messageHistoryLength,
  };
}
