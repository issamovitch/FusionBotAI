import "server-only";

import { Prisma } from "@prisma/client";

import { describeAiFailure, resolveBotAi } from "@/lib/ai/bot";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { db } from "@/lib/db";
import {
  runButtonAction,
  runTypedMessage,
  type ChatTurnMessage,
  type ChatTurnTrace,
} from "@/lib/flows/chat-runtime";
import { persistFlowMessages } from "@/lib/flows/messages";
import { buildVoiceReplyPayload } from "@/lib/flows/voice-reply";
import {
  parseMessagePayload,
  type MessagePayload,
} from "@/lib/flows/message-payload";
import type { FlowButton, FlowClickSave } from "@/lib/flows/types";

export const TEST_CHANNEL = "test";
export const TEST_VISITOR_ID = "dashboard-test";

const HISTORY_LIMIT = 20;
const HISTORY_PAGE = 100;

export class TestChatError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "TestChatError";
    this.status = status;
  }
}

export type TestMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  payload: MessagePayload | null;
  createdAt: string;
  delayBeforeMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  model?: string | null;
};

export type TestTurnReply = {
  messages: TestMessage[];
  trace: ChatTurnTrace;
  url?: string;
};

const TEST_BOT_SELECT = {
  id: true,
  name: true,
  createdAt: true,
  instructions: true,
  systemPrompt: true,
  fallbackMessage: true,
  maxOutputTokens: true,
  aiAccess: true,
  aiProvider: true,
  model: true,
  apiKey: true,
  apiKeyProvider: true,
  elevenlabsApiKey: true,
  elevenlabsVoiceId: true,
  elevenlabsTtsEnabled: true,
  agency: { select: { email: true, plan: true } },
} as const;

async function ensureTestContact(botId: string): Promise<string> {
  const now = new Date();
  const contact = await db.contact.upsert({
    where: {
      botId_channel_visitorId: {
        botId,
        channel: TEST_CHANNEL,
        visitorId: TEST_VISITOR_ID,
      },
    },
    create: {
      botId,
      channel: TEST_CHANNEL,
      visitorId: TEST_VISITOR_ID,
      firstName: "Test",
      language: "en",
      firstSeen: now,
      lastSeen: now,
    },
    update: { lastSeen: now },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      avatarUrl: true,
      country: true,
    },
  });
  return contact.id;
}

function toTestMessage(row: {
  id: string;
  role: "user" | "assistant" | "admin";
  content: string;
  payload: Prisma.JsonValue;
  createdAt: Date;
  tokensIn?: number;
  tokensOut?: number;
  aiModel?: string | null;
}): TestMessage {
  return {
    id: row.id,
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    payload: parseMessagePayload(row.payload),
    createdAt: row.createdAt.toISOString(),
    tokensIn: row.tokensIn ?? 0,
    tokensOut: row.tokensOut ?? 0,
    model: row.aiModel ?? null,
  };
}

/** Last messages of the bot's test conversation, oldest first. */
export async function loadTestHistory(botId: string): Promise<TestMessage[]> {
  const contactId = await ensureTestContact(botId);
  const rows = await db.message.findMany({
    where: { contactId },
    orderBy: { createdAt: "desc" },
    take: HISTORY_PAGE,
    select: {
      id: true,
      role: true,
      content: true,
      payload: true,
      createdAt: true,
      tokensIn: true,
      tokensOut: true,
      aiModel: true,
    },
  });
  return rows.reverse().map(toTestMessage);
}

/** Removes the test conversation; the contact row is kept. */
export async function resetTestConversation(botId: string): Promise<void> {
  const contact = await db.contact.findFirst({
    where: {
      botId,
      channel: TEST_CHANNEL,
      visitorId: TEST_VISITOR_ID,
    },
    select: { id: true },
  });
  if (!contact) return;
  await db.message.deleteMany({ where: { contactId: contact.id } });
}

async function loadTestTurn({
  botId,
  message,
  click,
}: {
  botId: string;
  message?: string;
  click?: {
    label: string;
    action: FlowButton["action"];
    save?: FlowClickSave;
  };
}): Promise<TestTurnReply> {
  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: TEST_BOT_SELECT,
  });
  if (!bot) throw new TestChatError("Chatbot not found.", 404);

  const contactId = await ensureTestContact(botId);
  const botAi = resolveBotAi(bot);
  const userRow = await db.message.create({
    data: {
      contactId,
      botId,
      channel: TEST_CHANNEL,
      role: "user",
      content: click?.label ?? message ?? "",
    },
    select: {
      id: true,
      createdAt: true,
    },
  });

  const recent = await db.message.findMany({
    where: { contactId },
    orderBy: { createdAt: "desc" },
    take: HISTORY_LIMIT,
    select: { role: true, content: true },
  });
  const history = recent
    .slice()
    .reverse()
    .map((entry) => ({ role: entry.role, content: entry.content }));

  const contact = await db.contact.findUniqueOrThrow({
    where: { id: contactId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      avatarUrl: true,
      country: true,
    },
  });

  const maxOutputTokens =
    botAi.access === "free"
      ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
      : bot.maxOutputTokens;

  const turnBot = {
    id: bot.id,
    name: bot.name,
    instructions: (bot.instructions || bot.systemPrompt || "").trim(),
    fallbackMessage: bot.fallbackMessage,
    ownerEmail: bot.agency?.email ?? null,
    aiAccess: bot.aiAccess,
    aiProvider: bot.aiProvider,
    apiKey: bot.apiKey,
    apiKeyProvider: bot.apiKeyProvider,
    agency: bot.agency,
  };
  const runtimeContact = { ...contact, botId: bot.id };

  let trace: ChatTurnTrace;
  let outgoing: ChatTurnMessage[] = [];
  let normalAiReply = false;
  let url: string | undefined;

  try {
    if (click) {
      const result = await runButtonAction({
        bot: turnBot,
        ai: botAi.service,
        contact: runtimeContact,
        history,
        action: click.action,
        save: click.save,
        isTest: true,
        allowAi: true,
        maxOutputTokens,
      });
      trace = result.trace;
      if (result.kind === "url") {
        url = result.url;
      } else {
        outgoing = result.messages;
      }
    } else {
      const result = await runTypedMessage({
        bot: turnBot,
        ai: botAi.service,
        contact: runtimeContact,
        message: message ?? "",
        history,
        isFirstMessage: recent.length <= 1,
        allowAi: true,
        isTest: true,
        maxOutputTokens,
      });
      if (result.kind !== "reply") {
        trace = {
          flows: [],
          chainLimitReached: false,
          tokensIn: 0,
          tokensOut: 0,
        };
      } else {
        trace = result.trace;
        outgoing = result.messages;
        normalAiReply = Boolean(result.normalAiReply);
      }
    }
  } catch (error) {
    throw new TestChatError(
      describeAiFailure({
        provider: botAi.provider,
        operation: "chat",
        error,
      }),
      502,
    );
  }

  if (
    normalAiReply &&
    outgoing.length === 1 &&
    outgoing[0].payload.kind === "text"
  ) {
    const voiced = await buildVoiceReplyPayload({
      bot: {
        id: bot.id,
        elevenlabsApiKey: bot.elevenlabsApiKey,
        elevenlabsVoiceId: bot.elevenlabsVoiceId,
        elevenlabsTtsEnabled: bot.elevenlabsTtsEnabled,
      },
      text: outgoing[0].text,
      fallbackPayload: outgoing[0].payload,
      logPrefix: "test-chat",
    });
    outgoing = [{ ...outgoing[0], payload: voiced }];
  }

  const assistantEvents = await persistFlowMessages({
    botId,
    contactId,
    channel: TEST_CHANNEL,
    messages: outgoing.map((entry) => ({
      text: entry.text,
      payload: entry.payload,
      delayBeforeMs: entry.delayBeforeMs,
      tokensIn: entry.tokensIn,
      tokensOut: entry.tokensOut,
      model: entry.model,
    })),
    isTest: true,
  });

  const messages: TestMessage[] = [
    {
      id: userRow.id,
      role: "user",
      content: click?.label ?? message ?? "",
      payload: null,
      createdAt: userRow.createdAt.toISOString(),
    },
    ...assistantEvents.map((event) => ({
      id: event.id,
      role: "assistant" as const,
      content: event.content,
      payload: event.payload ?? null,
      createdAt: event.createdAt,
      ...(event.delayBeforeMs
        ? { delayBeforeMs: event.delayBeforeMs }
        : {}),
      tokensIn: event.tokensIn,
      tokensOut: event.tokensOut,
      model: event.model ?? null,
    })),
  ];

  return { messages, trace, ...(url ? { url } : {}) };
}

export async function runTestTurn(
  botId: string,
  message: string,
): Promise<TestTurnReply> {
  return loadTestTurn({ botId, message });
}

export async function runTestClick(
  botId: string,
  click: {
    label: string;
    action: FlowButton["action"];
    save?: FlowClickSave;
  },
): Promise<TestTurnReply> {
  return loadTestTurn({ botId, click });
}
