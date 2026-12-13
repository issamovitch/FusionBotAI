import "server-only";

import type { Prisma } from "@prisma/client";

import { describeAiFailure, resolveBotAi } from "@/lib/ai/bot";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { parseBlocks } from "@/lib/blocks/schema";
import { db } from "@/lib/db";
import {
  TEST_CHANNEL,
  buildTestTrace,
  type TestMessage,
  type TestTrace,
  type TestTraceLog,
  type TestTraceRun,
} from "@/lib/workflows/diagnostics";
import { persistWorkflowMessages } from "@/lib/workflows/messages";
import { runWorkflowTurn, startWorkflowRun } from "@/lib/workflows/runtime";
import { ensureTestContact } from "@/lib/workflows/store";

const HISTORY_LIMIT = 20;
const HISTORY_PAGE = 100;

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
} as const;

/** A user-facing test-chat failure (bad input, AI down, limit reached). */
export class TestChatError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "TestChatError";
    this.status = status;
  }
}

function toTestMessage(row: {
  id: string;
  role: "user" | "assistant" | "admin";
  content: string;
  parts: Prisma.JsonValue | null;
  createdAt: Date;
  aiModel?: string | null;
}): TestMessage {
  return {
    id: row.id,
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    blocks: parseBlocks(row.parts),
    createdAt: row.createdAt.toISOString(),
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
      parts: true,
      createdAt: true,
      aiModel: true,
    },
  });

  return rows.reverse().map(toTestMessage);
}

type TestTurnInput = {
  botId: string;
  message: string;
};

type TestTurnReply = {
  messages: TestMessage[];
  trace: TestTrace;
};

/** Runs persisted after `since`, grouped into the "Why" trace of one turn. */
async function collectTrace({
  botId,
  contactId,
  since,
  answer,
}: {
  botId: string;
  contactId: string;
  since: Date;
  answer?: {
    provider?: string;
    model?: string;
    tokensIn: number;
    tokensOut: number;
  };
}): Promise<TestTrace> {
  const [logRows, active] = await Promise.all([
    db.runLog.findMany({
      where: {
        run: { contactId, botId },
        createdAt: { gte: since },
      },
      orderBy: { createdAt: "asc" },
      select: {
        runId: true,
        stepKey: true,
        stepType: true,
        input: true,
        output: true,
        error: true,
        createdAt: true,
        run: {
          select: {
            id: true,
            status: true,
            endReason: true,
            workflow: { select: { name: true } },
          },
        },
      },
    }),
    db.workflowRun.findFirst({
      where: { contactId, status: { in: ["running", "waiting"] } },
      orderBy: { lastActivityAt: "desc" },
      select: { currentStepKey: true },
    }),
  ]);

  const runs = new Map<string, TestTraceRun>();
  for (const entry of logRows) {
    runs.set(entry.run.id, {
      id: entry.run.id,
      workflowName: entry.run.workflow.name,
      status: entry.run.status,
      endReason: entry.run.endReason,
    });
  }

  const logs: TestTraceLog[] = logRows.map((entry) => ({
    runId: entry.runId,
    stepKey: entry.stepKey,
    stepType: entry.stepType,
    input: entry.input,
    output: entry.output,
    error: entry.error,
    createdAt: entry.createdAt.toISOString(),
  }));

  return buildTestTrace({
    logs,
    runs: [...runs.values()],
    activeStepKey: active?.currentStepKey ?? null,
    answer,
  });
}

/**
 * Runs one dashboard test message through the real engine and AI settings.
 *
 * Identical to `/api/chat` except: no rate limit, no free-reply metering, no
 * failure alerts/emails, no realtime broadcasts, and runs use the test contact
 * (channel "test") so visitors, Contacts and stats never see them.
 */
export async function runTestTurn({
  botId,
  message,
}: TestTurnInput): Promise<TestTurnReply> {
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
      content: message,
      parts: [{ text: message }] as Prisma.InputJsonValue,
    },
    select: { id: true, createdAt: true },
  });

  const [messageCount, recent] = await Promise.all([
    db.message.count({ where: { contactId } }),
    db.message.findMany({
      where: { contactId },
      orderBy: { createdAt: "desc" },
      take: HISTORY_LIMIT,
      select: { role: true, content: true, parts: true },
    }),
  ]);

  const historyRows = recent.slice().reverse();
  const systemInstruction = (bot.instructions || bot.systemPrompt || "").trim();
  const maxOutputTokens =
    botAi.access === "free"
      ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
      : bot.maxOutputTokens;

  const since = new Date();
  let traceAnswer: {
    provider?: string;
    model?: string;
    tokensIn: number;
    tokensOut: number;
  } | undefined;

  const replyMessages: TestMessage[] = [];

  const turn = await runWorkflowTurn(
    {
      botId,
      contactId,
      channel: TEST_CHANNEL,
      message,
      isFirstMessage: messageCount === 1,
      history: historyRows.map((entry) => ({
        role: entry.role,
        content: entry.content,
      })),
      systemInstruction,
    },
    botAi.service,
    // Test chats always exercise the router, even when the free cap is full:
    // nothing is metered here.
    { allowAi: true },
  ).catch((error: unknown) => {
    throw new TestChatError(
      `The workflow engine failed: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      500,
    );
  });

  if (turn.type === "workflow" && turn.result.messages.length > 0) {
    const events = await persistWorkflowMessages({
      botId,
      contactId,
      channel: TEST_CHANNEL,
      messages: turn.result.messages,
      isTest: true,
    });

    for (const event of events) {
      replyMessages.push({
        id: event.id,
        role: "assistant",
        content: event.content,
        blocks: event.blocks ?? [],
        createdAt: event.createdAt,
      });
    }
  } else if (turn.type === "answer") {
    const text = turn.answer.text.trim() || bot.fallbackMessage;
    const parts = turn.answer.parts ?? [{ text }];

    const row = await db.message.create({
      data: {
        contactId,
        botId,
        channel: TEST_CHANNEL,
        role: "assistant",
        content: text,
        tokensIn: turn.answer.tokensIn,
        tokensOut: turn.answer.tokensOut,
        ...(turn.answer.model ? { aiModel: turn.answer.model } : {}),
        aiReply: true,
        parts: parts as Prisma.InputJsonValue,
      },
      select: { id: true, createdAt: true },
    });

    replyMessages.push({
      id: row.id,
      role: "assistant",
      content: text,
      blocks: parseBlocks(parts),
      createdAt: row.createdAt.toISOString(),
      model: turn.answer.model ?? null,
    });

    traceAnswer = {
      provider: turn.answer.provider,
      model: turn.answer.model,
      tokensIn: turn.answer.tokensIn,
      tokensOut: turn.answer.tokensOut,
    };
  } else if (turn.type === "unavailable") {
    throw new TestChatError(
      "The AI provider is rate limited right now. Try again in a minute.",
      429,
    );
  } else {
    // No workflow matched: answer like the live chat does.
    let reply;
    try {
      reply = await botAi.service.chat({
        systemInstruction,
        history: historyRows.map((entry) => ({
          role: entry.role,
          content: entry.content,
          parts: entry.parts,
        })),
        maxOutputTokens,
      });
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

    const text = reply.text?.trim() || bot.fallbackMessage;
    const parts = reply.parts.length > 0 ? reply.parts : [{ text }];

    const row = await db.message.create({
      data: {
        contactId,
        botId,
        channel: TEST_CHANNEL,
        role: "assistant",
        content: text,
        tokensIn: reply.tokensIn,
        tokensOut: reply.tokensOut,
        ...(reply.model ? { aiModel: reply.model } : {}),
        aiReply: Boolean(reply.text?.trim()),
        parts: parts as Prisma.InputJsonValue,
      },
      select: { id: true, createdAt: true },
    });

    replyMessages.push({
      id: row.id,
      role: "assistant",
      content: text,
      blocks: parseBlocks(parts),
      createdAt: row.createdAt.toISOString(),
      model: reply.model ?? null,
    });

    traceAnswer = {
      provider: reply.provider,
      model: reply.model,
      tokensIn: reply.tokensIn,
      tokensOut: reply.tokensOut,
    };
  }

  const trace = await collectTrace({
    botId,
    contactId,
    since,
    answer: traceAnswer,
  });

  // The user bubble is returned too so the panel can use the stored id.
  replyMessages.unshift(toTestMessage({
    ...userRow,
    role: "user",
    content: message,
    parts: [{ text: message }] as Prisma.JsonValue,
    aiModel: null,
  }));

  return { messages: replyMessages, trace };
}

/**
 * "Go to workflow" buttons inside a test reply. Same engine entry as the
 * widget (`/api/chat/workflow`), but against the test contact, with no
 * metering, alerts or broadcasts.
 */
export async function runTestWorkflowStart({
  botId,
  workflowId,
}: {
  botId: string;
  workflowId: string;
}): Promise<TestTurnReply> {
  const contactId = await ensureTestContact(botId);
  const since = new Date();

  const turn = await startWorkflowRun({
    botId,
    contactId,
    channel: TEST_CHANNEL,
    workflowId,
  }).catch((error: unknown) => {
    throw new TestChatError(
      `The workflow engine failed: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      500,
    );
  });

  if (!turn) {
    throw new TestChatError("That workflow is not available.", 404);
  }

  const events = await persistWorkflowMessages({
    botId,
    contactId,
    channel: TEST_CHANNEL,
    messages: turn.messages,
    isTest: true,
  });

  const trace = await collectTrace({ botId, contactId, since });

  return {
    messages: events.map((event) => ({
      id: event.id,
      role: "assistant" as const,
      content: event.content,
      blocks: event.blocks ?? [],
      createdAt: event.createdAt,
    })),
    trace,
  };
}
