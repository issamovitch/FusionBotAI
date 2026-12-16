import type { Prisma } from "@prisma/client";

import {
  freeRepliesCap,
  freeUsageState,
  freeUsageWindow,
  type FreeUsageState,
} from "@/lib/ai/free-usage";
import {
  resolveAiAccess,
  type AiAccess,
} from "@/lib/ai/models";
import {
  normalizeBusinessHours,
  type BusinessHoursConfig,
} from "@/lib/business-hours";
import { db } from "@/lib/db";
import {
  normalizeAllowedDomains,
} from "@/lib/allowed-domains";
import {
  normalizeMenuConfig,
  type BotMenuConfig,
} from "@/lib/menu-config";
import {
  normalizeProactiveGreeting,
  type ProactiveGreetingConfig,
} from "@/lib/proactive-greeting";
import { maskSecret } from "@/lib/secrets";
import {
  widgetThemeFromBot,
  type WidgetTheme,
} from "@/lib/widget-theme";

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
  color: true,
  language: true,
  dialect: true,
  aiProvider: true,
  model: true,
  aiAccess: true,
  apiKey: true,
  apiKeyProvider: true,
  aiUsage: {
    orderBy: { period: "desc" },
    take: 1,
    select: { period: true, replies: true },
  },
  lastAiError: true,
  lastAiErrorAt: true,
  instructions: true,
  fallbackMessage: true,
  temperature: true,
  maxOutputTokens: true,
  messageHistoryLength: true,
  menuConfig: true,
  active: true,
  allowedDomains: true,
  businessHours: true,
  proactiveGreeting: true,
  status: true,
  createdAt: true,
  themeMode: true,
  themeFont: true,
  themeSubtitle: true,
  launcherIconUrl: true,
  launcherPosition: true,
  themeCorners: true,
  themeSize: true,
  customCss: true,
  agency: { select: { email: true } },
  contacts: {
    where: { channel: { not: "test" }, handoffAt: { not: null } },
    select: { id: true },
  },
  _count: {
    select: {
      leads: true,
      contacts: { where: { channel: { not: "test" } } },
    },
  },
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
  /** Non-test contacts currently paused in handoff mode for this chatbot. */
  handoffContacts: number;
  createdAt: string;
  avatarUrl: string | null;
  welcomeMessage: string;
  /** Brand color and full widget appearance for the Style tab. */
  color: string;
  theme: WidgetTheme;
  language: string;
  dialect: string | null;
  /** Provider/model come from the dashboard catalog; null only on legacy rows. */
  aiProvider: string | null;
  model: string | null;
  /** Access option: free platform OpenAI, or an own-key provider. */
  aiAccess: AiAccess;
  /** This month's free reply usage (own-key bots show "Unlimited"). */
  freeUsage: FreeUsageState;
  /** The key itself is never sent to the browser. */
  hasApiKey: boolean;
  /** `••••1234` when a key is saved, null otherwise. */
  apiKeyMask: string | null;
  apiKeyProvider: string | null;
  lastAiError: string | null;
  lastAiErrorAt: string | null;
  instructions: string | null;
  fallbackMessage: string;
  temperature: number;
  maxOutputTokens: number;
  messageHistoryLength: number;
  /** Widget header menu configuration (Tools tab). */
  menu: BotMenuConfig;
  /** Inactive chatbots do not load in the public widget/chat pages. */
  active: boolean;
  /** Hostnames where the widget may run; empty means everywhere. */
  allowedDomains: string[];
  businessHours: BusinessHoursConfig;
  proactiveGreeting: ProactiveGreetingConfig;
};

export function toChatbotRow(bot: ChatbotRecord): ChatbotRow {
  const aiAccess = resolveAiAccess(
    bot.aiAccess,
    bot.apiKeyProvider,
    Boolean(bot.apiKey),
  );

  // The relation holds the newest period; only use it when it is the current
  // window, so a rolled-over month starts back at zero.
  const window = freeUsageWindow(bot.createdAt);
  const usageRow = bot.aiUsage.find((row) => row.period === window.period);

  return {
    id: bot.id,
    publicId: bot.publicId,
    agencyId: bot.agencyId,
    name: bot.name,
    description: bot.systemPrompt,
    status: bot.status,
    userEmail: bot.agency?.email ?? null,
    contacts: bot._count.contacts,
    handoffContacts: bot.contacts.length,
    createdAt: bot.createdAt.toISOString(),
    avatarUrl: bot.avatarUrl ? `/api/widget/${bot.publicId}/logo` : null,
    welcomeMessage: bot.welcomeMessage,
    color: bot.color,
    theme: widgetThemeFromBot(bot, bot.publicId),
    language: bot.language,
    dialect: bot.dialect,
    aiProvider: bot.aiProvider,
    model: bot.model,
    aiAccess,
    freeUsage: freeUsageState({
      createdAt: bot.createdAt,
      replies: usageRow?.replies ?? 0,
      cap: freeRepliesCap(),
    }),
    hasApiKey: Boolean(bot.apiKey),
    apiKeyMask: maskSecret(bot.apiKey),
    apiKeyProvider: bot.apiKeyProvider,
    lastAiError: bot.lastAiError,
    lastAiErrorAt: bot.lastAiErrorAt?.toISOString() ?? null,
    instructions: bot.instructions,
    fallbackMessage: bot.fallbackMessage,
    temperature: bot.temperature,
    maxOutputTokens: bot.maxOutputTokens,
    messageHistoryLength: bot.messageHistoryLength,
    menu: normalizeMenuConfig(bot.menuConfig),
    active: bot.active,
    allowedDomains: normalizeAllowedDomains(bot.allowedDomains),
    businessHours: normalizeBusinessHours(bot.businessHours),
    proactiveGreeting: normalizeProactiveGreeting(bot.proactiveGreeting),
  };
}
