import "server-only";

import type { Prisma } from "@prisma/client";

import { buildFlowTools, routingSystemInstruction } from "@/lib/ai/flow-routing";
import type { AiService } from "@/lib/ai/service";
import type { AiHistoryMessage } from "@/lib/ai/types";
import { db } from "@/lib/db";
import {
  MAX_CHAINED_FLOW_RUNS,
  newChainState,
  runFlowById,
  type ChainState,
  type FlowEngineTrace,
} from "@/lib/flows/engine";
import type { KnowledgeBaseBot } from "@/lib/knowledge/access";
import {
  buildKnowledgeSystemInstruction,
  passingKnowledgeChunks,
  retrieveKnowledgeForMessage,
} from "@/lib/knowledge/search";
import {
  textPayload,
  type MessagePayload,
} from "@/lib/flows/message-payload";
import {
  loadFlowRuntime,
  runtimeVariables,
  writeRuntimeVariable,
  type FlowRuntime,
  type RuntimeContact,
} from "@/lib/flows/runtime-variables";
import type {
  FlowButton,
  FlowClickSave,
  FlowParameterType,
  FlowTriggerParameter,
} from "@/lib/flows/types";
import { validateParameterValue } from "@/lib/flows/validation";

export type ChatTurnBot = KnowledgeBaseBot & {
  id: string;
  name: string;
  instructions: string;
  fallbackMessage: string;
  ownerEmail?: string | null;
};

export type ChatTurnMessage = {
  stepKey: string;
  text: string;
  payload: MessagePayload;
  delayBeforeMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  model?: string;
};

export type ChatTurnTrace = {
  trigger?: "conversation_start" | "ai" | "button";
  flowName?: string;
  reason?: string;
  parameters?: Array<{
    key: string;
    name: string;
    type: FlowParameterType;
    value: string;
  }>;
  missing?: string[];
  flows: FlowEngineTrace[];
  chainLimitReached: boolean;
  aiAsked?: boolean;
  /** AI node calls that ran inside the triggered flow(s). */
  aiNodeCalls?: number;
  error?: string;
  model?: string;
  tokensIn: number;
  tokensOut: number;
};

export type ChatTurnResult =
  | {
      kind: "reply";
      messages: ChatTurnMessage[];
      trace: ChatTurnTrace;
      contactUpdated: boolean;
      aiUsed: boolean;
      /** Extra AI node calls (free-tier metering). */
      aiNodeCalls?: number;
      /** True when this is a normal AI text answer (eligible for TTS). */
      normalAiReply?: boolean;
    }
  | { kind: "limit" };

function emptyTrace(): ChatTurnTrace {
  return { flows: [], chainLimitReached: false, tokensIn: 0, tokensOut: 0 };
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function parseParameters(value: Prisma.JsonValue): FlowTriggerParameter[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) return [];
    const item = entry as Record<string, unknown>;
    const key = asString(item.key);
    const variable = asString(item.variable);
    const type = ["text", "name", "email", "phone", "number", "date"].includes(
      String(item.type),
    )
      ? (item.type as FlowParameterType)
      : "text";
    if (!key || !variable) return [];
    return [
      {
        key,
        name: asString(item.name) || key,
        description: asString(item.description),
        type,
        variable,
      },
    ];
  });
}

async function findConversationStartFlow(botId: string, isTest: boolean) {
  if (!isTest) {
    return db.flow.findFirst({
      where: {
        botId,
        triggerType: "conversation_start",
        active: true,
      },
      orderBy: { createdAt: "asc" },
      select: { id: true, name: true },
    });
  }

  // Test chat tests the draft trigger settings too (and ignores Active).
  const rows = await db.flow.findMany({
    where: { botId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      triggerType: true,
      draft: { select: { name: true, triggerType: true } },
    },
  });
  const match = rows.find(
    (flow) => (flow.draft?.triggerType ?? flow.triggerType) === "conversation_start",
  );
  return match
    ? { id: match.id, name: match.draft?.name ?? match.name }
    : null;
}

async function findAiFlows(botId: string, isTest: boolean) {
  if (!isTest) {
    return db.flow.findMany({
      where: { botId, triggerType: "ai", active: true },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        name: true,
        triggerName: true,
        triggerDescription: true,
        triggerParameters: true,
      },
    });
  }

  const draftSelect = {
    name: true,
    triggerType: true,
    triggerName: true,
    triggerDescription: true,
    triggerParameters: true,
  } as const;
  const rows = await db.flow.findMany({
    where: { botId },
    orderBy: { createdAt: "asc" },
    select: {
      id: true,
      name: true,
      triggerType: true,
      triggerName: true,
      triggerDescription: true,
      triggerParameters: true,
      draft: { select: draftSelect },
    },
  });
  return rows.flatMap((flow) => {
    const draft = flow.draft;
    if ((draft?.triggerType ?? flow.triggerType) !== "ai") return [];
    return [
      {
        id: flow.id,
        name: draft?.name ?? flow.name,
        triggerName: draft?.triggerName ?? flow.triggerName,
        triggerDescription: draft?.triggerDescription ?? flow.triggerDescription,
        triggerParameters: draft?.triggerParameters ?? flow.triggerParameters,
      },
    ];
  });
}

async function loadRuntimeFor({
  bot,
  contact,
  isTest,
}: {
  bot: ChatTurnBot;
  contact: RuntimeContact;
  isTest: boolean;
}): Promise<FlowRuntime> {
  return loadFlowRuntime({
    botId: bot.id,
    botName: bot.name,
    instructions: bot.instructions,
    ownerEmail: bot.ownerEmail ?? null,
    contact,
    isTest,
  });
}

function traceFromEngine(
  trace: ChatTurnTrace,
  result: Awaited<ReturnType<typeof runFlowById>>,
): ChatTurnTrace {
  trace.flows.push(...result.traces);
  trace.chainLimitReached = result.chain.limitReached;
  trace.aiNodeCalls = result.chain.aiCalls;
  trace.tokensIn += result.chain.tokensIn;
  trace.tokensOut += result.chain.tokensOut;
  if (result.error === "chain_limit") {
    trace.error = `Flow chain limit (${MAX_CHAINED_FLOW_RUNS}) reached.`;
  } else if (result.error) {
    trace.error = result.traces.at(-1)?.error ?? result.error;
  }
  return trace;
}

function missingLabels(
  parameters: FlowTriggerParameter[],
  missingKeys: Set<string>,
): string[] {
  return parameters
    .filter((parameter) => missingKeys.has(parameter.key))
    .map((parameter) => parameter.name || parameter.key);
}

function parameterPrompt(
  parameters: FlowTriggerParameter[],
  missingKeys: Set<string>,
): string {
  const lines = parameters
    .filter((parameter) => missingKeys.has(parameter.key))
    .map(
      (parameter) =>
        `- ${parameter.name || parameter.key} (${parameter.type}): ${
          parameter.description || "needed for this flow"
        }`,
    );
  return lines.join("\n");
}

function fallbackQuestion(
  parameters: FlowTriggerParameter[],
  missingKeys: Set<string>,
): string {
  const names = parameters
    .filter((parameter) => missingKeys.has(parameter.key))
    .map((parameter) => parameter.description || parameter.name)
    .filter(Boolean);
  return names.length > 0
    ? `Could you share: ${names.join("; ")}?`
    : "Could you share a few more details?";
}

/**
 * Asks the visitor for missing trigger parameters in their language.
 * Uses the regular chat call, so the message reads naturally.
 */
async function askForParameters({
  ai,
  bot,
  history,
  parameters,
  missingKeys,
  maxOutputTokens,
}: {
  ai: AiService;
  bot: ChatTurnBot;
  history: AiHistoryMessage[];
  parameters: FlowTriggerParameter[];
  missingKeys: Set<string>;
  maxOutputTokens?: number;
}): Promise<{ text: string; tokensIn: number; tokensOut: number; model?: string }> {
  const details = parameterPrompt(parameters, missingKeys);
  const systemInstruction = [
    bot.instructions.trim(),
    [
      "Ask the visitor for the missing details below, in the visitor's language.",
      "Use one short, natural message. Do not invent or assume any value, and do not mention internal field names.",
      details,
    ]
      .filter(Boolean)
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");

  try {
    const reply = await ai.chat({
      systemInstruction,
      history,
      ...(maxOutputTokens ? { maxOutputTokens } : {}),
    });
    const text = reply.text.trim();
    if (!text) throw new Error("empty answer");
    return {
      text,
      tokensIn: reply.tokensIn,
      tokensOut: reply.tokensOut,
      model: reply.model,
    };
  } catch {
    return {
      text: fallbackQuestion(parameters, missingKeys),
      tokensIn: 0,
      tokensOut: 0,
    };
  }
}

async function answerFromChat({
  ai,
  bot,
  systemInstruction,
  history,
  maxOutputTokens,
}: {
  ai: AiService;
  bot: ChatTurnBot;
  systemInstruction?: string;
  history: AiHistoryMessage[];
  maxOutputTokens?: number;
}): Promise<{
  text: string;
  tokensIn: number;
  tokensOut: number;
  model?: string;
}> {
  const reply = await ai.chat({
    systemInstruction: systemInstruction ?? bot.instructions,
    history,
    ...(maxOutputTokens ? { maxOutputTokens } : {}),
  });
  return {
    text: reply.text.trim() || bot.fallbackMessage,
    tokensIn: reply.tokensIn,
    tokensOut: reply.tokensOut,
    model: reply.model,
  };
}

export type TypedMessageInput = {
  bot: ChatTurnBot;
  ai: AiService;
  contact: RuntimeContact;
  /** The visitor's current message (transcript for voice messages). */
  message: string;
  history: AiHistoryMessage[];
  isFirstMessage: boolean;
  /** False at the free cap: flows still start, but the AI router is skipped. */
  allowAi: boolean;
  /** Test chat runs inactive flows and is not metered. */
  isTest: boolean;
  maxOutputTokens?: number;
};

/**
 * Runs one typed visitor message: conversation start, AI routing with trigger
 * tools, parameter collection, or a normal answer.
 */
export async function runTypedMessage({
  bot,
  ai,
  contact,
  message,
  history,
  isFirstMessage,
  allowAi,
  isTest,
  maxOutputTokens,
}: TypedMessageInput): Promise<ChatTurnResult> {
  const trace = emptyTrace();
  const runtime = await loadRuntimeFor({ bot, contact, isTest });

  if (isFirstMessage) {
    const startFlow = await findConversationStartFlow(bot.id, isTest);
    if (startFlow) {
      trace.trigger = "conversation_start";
      trace.flowName = startFlow.name;
      const result = await runFlowById({
        flowId: startFlow.id,
        runtime,
        chain: newChainState(),
        ignoreActive: isTest,
        useDraft: isTest,
        ai,
        allowAi,
        maxOutputTokens,
        history,
      });
      traceFromEngine(trace, result);
      return {
        kind: "reply",
        messages: result.messages.map((message) => ({
          stepKey: message.stepKey,
          text: message.text,
          payload: message.payload,
          delayBeforeMs: message.delayBeforeMs,
        })),
        trace,
        contactUpdated: runtime.contactUpdated,
        aiUsed: false,
        aiNodeCalls: result.chain.aiCalls,
      };
    }
  }

  if (!allowAi) return { kind: "limit" };

  // Knowledge Base search never throws: failures are logged and the AI answers
  // without Knowledge Base content.
  const knowledge = await retrieveKnowledgeForMessage({
    bot,
    query: message,
    contactId: contact.id,
  });
  const systemInstruction = buildKnowledgeSystemInstruction(
    bot.instructions,
    passingKnowledgeChunks(knowledge),
  );

  const flows = await findAiFlows(bot.id, isTest);
  const tools = buildFlowTools(
    flows.map((flow) => ({
      id: flow.id,
      triggerName: flow.triggerName,
      triggerDescription: flow.triggerDescription,
      triggerParameters: parseParameters(flow.triggerParameters),
    })),
  );

  if (tools.length === 0) {
    const answer = await answerFromChat({
      ai,
      bot,
      systemInstruction,
      history,
      maxOutputTokens,
    });
    return {
      kind: "reply",
      messages: [
        {
          stepKey: "answer",
          text: answer.text,
          payload: textPayload(answer.text),
          tokensIn: answer.tokensIn,
          tokensOut: answer.tokensOut,
          ...(answer.model ? { model: answer.model } : {}),
        },
      ],
      trace: {
        ...trace,
        model: answer.model,
        tokensIn: answer.tokensIn,
        tokensOut: answer.tokensOut,
      },
      contactUpdated: runtime.contactUpdated,
      aiUsed: true,
      normalAiReply: true,
    };
  }

  const decision = await ai.route({
    systemInstruction: routingSystemInstruction(systemInstruction),
    history,
    tools,
  });

  if (!decision || decision.kind === "answer") {
    if (decision?.kind === "answer") {
      const text = decision.text.trim();
      if (text) {
        trace.model = decision.model;
        trace.tokensIn = decision.tokensIn;
        trace.tokensOut = decision.tokensOut;
        return {
          kind: "reply",
          messages: [
            {
              stepKey: "answer",
              text,
              payload: textPayload(text),
              tokensIn: decision.tokensIn,
              tokensOut: decision.tokensOut,
              ...(decision.model ? { model: decision.model } : {}),
            },
          ],
          trace,
          contactUpdated: runtime.contactUpdated,
          aiUsed: true,
          normalAiReply: true,
        };
      }
    }

    const answer = await answerFromChat({
      ai,
      bot,
      systemInstruction,
      history,
      maxOutputTokens,
    });
    return {
      kind: "reply",
      messages: [
        {
          stepKey: "answer",
          text: answer.text,
          payload: textPayload(answer.text),
          tokensIn: answer.tokensIn,
          tokensOut: answer.tokensOut,
          ...(answer.model ? { model: answer.model } : {}),
        },
      ],
      trace: {
        ...trace,
        model: answer.model,
        tokensIn: answer.tokensIn,
        tokensOut: answer.tokensOut,
      },
      contactUpdated: runtime.contactUpdated,
      aiUsed: true,
      normalAiReply: true,
    };
  }

  const flow = flows.find((entry) => entry.id === decision.name);
  if (!flow) {
    const answer = await answerFromChat({
      ai,
      bot,
      systemInstruction,
      history,
      maxOutputTokens,
    });
    return {
      kind: "reply",
      messages: [
        {
          stepKey: "answer",
          text: answer.text,
          payload: textPayload(answer.text),
          tokensIn: answer.tokensIn,
          tokensOut: answer.tokensOut,
          ...(answer.model ? { model: answer.model } : {}),
        },
      ],
      trace: {
        ...trace,
        model: answer.model,
        tokensIn: answer.tokensIn,
        tokensOut: answer.tokensOut,
      },
      contactUpdated: runtime.contactUpdated,
      aiUsed: true,
      normalAiReply: true,
    };
  }

  const parameters = parseParameters(flow.triggerParameters);
  const reason = asString(decision.arguments.reason) || undefined;
  const valid: Array<{ parameter: FlowTriggerParameter; value: string }> = [];
  const missing = new Set<string>();
  const collected: Array<{
    key: string;
    name: string;
    type: FlowParameterType;
    value: string;
  }> = [];

  for (const parameter of parameters) {
    const raw = decision.arguments[parameter.key];
    const text =
      typeof raw === "string"
        ? raw
        : typeof raw === "number"
          ? String(raw)
          : "";
    if (!text.trim()) {
      missing.add(parameter.key);
      continue;
    }

    const validation = validateParameterValue(parameter.type, text);
    if (!validation.ok) {
      missing.add(parameter.key);
      continue;
    }

    valid.push({ parameter, value: validation.value });
    collected.push({
      key: parameter.key,
      name: parameter.name,
      type: parameter.type,
      value: validation.value,
    });
  }

  trace.trigger = "ai";
  trace.flowName = flow.name;
  trace.reason = reason;
  trace.model = decision.model;
  trace.tokensIn = decision.tokensIn;
  trace.tokensOut = decision.tokensOut;
  trace.parameters = collected;

  if (missing.size > 0) {
    trace.missing = missingLabels(parameters, missing);
    trace.aiAsked = true;
    const question = await askForParameters({
      ai,
      bot,
      history,
      parameters,
      missingKeys: missing,
      maxOutputTokens,
    });
    trace.tokensIn += question.tokensIn;
    trace.tokensOut += question.tokensOut;
    trace.model = trace.model ?? question.model;
    return {
      kind: "reply",
      messages: [
        {
          stepKey: "parameters",
          text: question.text,
          payload: textPayload(question.text),
          tokensIn: question.tokensIn,
          tokensOut: question.tokensOut,
          ...(question.model ? { model: question.model } : {}),
        },
      ],
      trace,
      contactUpdated: runtime.contactUpdated,
      aiUsed: true,
    };
  }

  for (const entry of valid) {
    await writeRuntimeVariable(runtime, entry.parameter.variable, entry.value);
  }

  const result = await runFlowById({
    flowId: flow.id,
    runtime,
    chain: newChainState(),
    ignoreActive: isTest,
    useDraft: isTest,
    ai,
    allowAi,
    maxOutputTokens,
    history,
  });
  traceFromEngine(trace, result);

  return {
    kind: "reply",
    messages: result.messages.map((message) => ({
      stepKey: message.stepKey,
      text: message.text,
      payload: message.payload,
      delayBeforeMs: message.delayBeforeMs,
    })),
    trace,
    contactUpdated: runtime.contactUpdated,
    aiUsed: true,
    aiNodeCalls: result.chain.aiCalls,
  };
}

export type ButtonActionInput = {
  bot: ChatTurnBot;
  ai: AiService;
  contact: RuntimeContact;
  history: AiHistoryMessage[];
  action: FlowButton["action"];
  save?: FlowClickSave;
  isTest: boolean;
  /** False at the free cap: ask for parameters without calling the model. */
  allowAi?: boolean;
  maxOutputTokens?: number;
};

export type ButtonActionResult =
  | {
      kind: "url";
      url: string;
      contactUpdated: boolean;
      trace: ChatTurnTrace;
    }
  | {
      kind: "reply";
      messages: ChatTurnMessage[];
      trace: ChatTurnTrace;
      contactUpdated: boolean;
      aiUsed: boolean;
      /** Extra AI node calls (free-tier metering). */
      aiNodeCalls?: number;
    };

/** Applies a button/quick-reply click: saves the value, then runs the flow. */
export async function runButtonAction({
  bot,
  ai,
  contact,
  history,
  action,
  save,
  isTest,
  allowAi = true,
  maxOutputTokens,
}: ButtonActionInput): Promise<ButtonActionResult> {
  const trace = emptyTrace();
  trace.trigger = "button";
  const runtime = await loadRuntimeFor({ bot, contact, isTest });

  if (save) {
    const variable = save.target === "variable" ? save.variable : save.field;
    if (variable) {
      await writeRuntimeVariable(runtime, variable, save.value);
    }
  }

  if (action.type === "url") {
    return {
      kind: "url",
      url: action.url,
      contactUpdated: runtime.contactUpdated,
      trace,
    };
  }

  const flow = await db.flow.findFirst({
    where: { id: action.flowId, botId: bot.id },
    select: {
      id: true,
      name: true,
      triggerType: true,
      triggerParameters: true,
      draft: {
        select: {
          name: true,
          triggerType: true,
          triggerParameters: true,
        },
      },
    },
  });

  if (!flow) {
    trace.error = "That flow no longer exists.";
    return {
      kind: "reply",
      messages: [],
      trace,
      contactUpdated: runtime.contactUpdated,
      aiUsed: false,
    };
  }

  const draft = isTest ? flow.draft : null;
  trace.flowName = draft?.name ?? flow.name;
  const triggerType = draft?.triggerType ?? flow.triggerType;
  const triggerParameters = draft?.triggerParameters ?? flow.triggerParameters;
  const parameters =
    triggerType === "ai" ? parseParameters(triggerParameters) : [];

  if (parameters.length > 0) {
    const values = runtimeVariables(runtime);
    const missing = new Set<string>();
    const valid: Array<{ parameter: FlowTriggerParameter; value: string }> = [];

    for (const parameter of parameters) {
      const raw = values[parameter.variable] ?? "";
      const validation = validateParameterValue(parameter.type, raw);
      if (!validation.ok) {
        missing.add(parameter.key);
        continue;
      }
      valid.push({ parameter, value: validation.value });
    }

    if (missing.size > 0) {
      trace.missing = missingLabels(parameters, missing);
      trace.aiAsked = allowAi;
      const question = allowAi
        ? await askForParameters({
            ai,
            bot,
            history,
            parameters,
            missingKeys: missing,
            maxOutputTokens,
          })
        : {
            text: fallbackQuestion(parameters, missing),
            tokensIn: 0,
            tokensOut: 0,
            model: undefined,
          };
      trace.tokensIn = question.tokensIn;
      trace.tokensOut = question.tokensOut;
      trace.model = question.model;
      return {
        kind: "reply",
        messages: [
          {
            stepKey: "parameters",
            text: question.text,
            payload: textPayload(question.text),
            tokensIn: question.tokensIn,
            tokensOut: question.tokensOut,
            ...(question.model ? { model: question.model } : {}),
          },
        ],
        trace,
        contactUpdated: runtime.contactUpdated,
        aiUsed: allowAi,
      };
    }

    for (const entry of valid) {
      await writeRuntimeVariable(
        runtime,
        entry.parameter.variable,
        entry.value,
      );
    }
  }

  const result = await runFlowById({
    flowId: flow.id,
    runtime,
    chain: newChainState(),
    ignoreActive: isTest,
    useDraft: isTest,
    ai,
    allowAi,
    maxOutputTokens,
    history,
  });
  traceFromEngine(trace, result);

  return {
    kind: "reply",
    messages: result.messages.map((message) => ({
      stepKey: message.stepKey,
      text: message.text,
      payload: message.payload,
      delayBeforeMs: message.delayBeforeMs,
    })),
    trace,
    contactUpdated: runtime.contactUpdated,
    aiUsed: false,
    aiNodeCalls: result.chain.aiCalls,
  };
}

/** Chain state is per visitor event; exported for the trace/tests. */
export type { ChainState };
