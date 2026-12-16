import "server-only";

import type { AiService } from "@/lib/ai/service";
import type { AiHistoryMessage } from "@/lib/ai/types";
import { logBotEvent } from "@/lib/bot-logs";
import { handoffMessageWithOfflineNotice } from "@/lib/business-hours";
import { db } from "@/lib/db";
import type { BotLogLevel, BotLogType } from "@/lib/log-types";
import { sendFlowEmail } from "@/lib/email";
import {
  readHandoffConfig,
  readSendEmailConfig,
  readStripeCheckoutConfig,
  readUpdateContactConfig,
} from "@/lib/flows/action-config";
import { executeApiRequest } from "@/lib/flows/api-request";
import { conditionMatches } from "@/lib/flows/conditions";
import {
  evaluateFormula,
  readAiNodeConfig,
  readApiRequestConfig,
  readSetVariableConfig,
} from "@/lib/flows/logic-config";
import {
  readCardConfig,
  readCarouselConfig,
  readEmbedConfig,
  readLinkConfig,
  readListConfig,
  readMediaConfig,
  readTypingDelayConfig,
} from "@/lib/flows/content-config";
import {
  isAcceptableMediaUrl,
  isHttpUrl,
  isMediaNodeType,
  MEDIA_NODE_LABELS,
  safeEmbedUrl,
} from "@/lib/flows/media";
import { readButtonsConfig, readQuickRepliesConfig } from "@/lib/flows/node-config";
import { FLOW_NODE_META } from "@/lib/flows/nodes";
import {
  buttonsPayload,
  cardPayload,
  carouselPayload,
  embedPayload,
  linkPayload,
  listPayload,
  mediaPayload,
  quickRepliesPayload,
  textPayload,
  type MessagePayload,
  type PayloadCard,
} from "@/lib/flows/message-payload";
import {
  runtimeVariables,
  writeRuntimeVariable,
  type FlowRuntime,
} from "@/lib/flows/runtime-variables";
import {
  flowTargetId,
  type FlowButton,
  type FlowStepSnapshot,
} from "@/lib/flows/types";
import { interpolateVariables } from "@/lib/flows/variables";
import { uploadInfoForUrl } from "@/lib/flows/uploads";
import { botStripeKey, createCheckoutSession } from "@/lib/stripe";

export const MAX_CHAINED_FLOW_RUNS = 5;
const MAX_STEPS_PER_FLOW = 500;
/** A flow may not keep the visitor waiting longer than this in total. */
const MAX_TOTAL_TYPING_DELAY_MS = 15_000;

export type ChainState = {
  count: number;
  flowIds: string[];
  flowNames: string[];
  limitReached: boolean;
  /** Total typing delay already applied to this visitor event. */
  delayedMs: number;
  /** AI node calls (each costs one free-tier reply). */
  aiCalls: number;
  tokensIn: number;
  tokensOut: number;
};

export function newChainState(): ChainState {
  return {
    count: 0,
    flowIds: [],
    flowNames: [],
    limitReached: false,
    delayedMs: 0,
    aiCalls: 0,
    tokensIn: 0,
    tokensOut: 0,
  };
}

export type FlowEngineMessage = {
  stepKey: string;
  text: string;
  payload: MessagePayload;
  /** Wait shown as a typing indicator before this message is revealed. */
  delayBeforeMs?: number;
};

export type FlowEngineTrace = {
  flowId: string;
  flowName: string;
  steps: Array<{ key: string; type: string }>;
  error?: string;
};

export type FlowEngineResult = {
  messages: FlowEngineMessage[];
  traces: FlowEngineTrace[];
  chain: ChainState;
  error?: string;
};

function interpolateButton(
  button: FlowButton,
  values: Record<string, string>,
): FlowButton {
  return {
    label: interpolateVariables(button.label, values).trim(),
    action:
      button.action.type === "url"
        ? {
            type: "url",
            url: interpolateVariables(button.action.url, values).trim(),
          }
        : {
            type: "flow",
            flowId: button.action.flowId.trim(),
          },
    ...(button.save
      ? {
          save: {
            ...button.save,
            ...(button.save.target === "variable"
              ? { variable: button.save.variable.trim() }
              : { field: button.save.field.trim() }),
            value: interpolateVariables(button.save.value, values).trim(),
          },
        }
      : {}),
  };
}

function interpolateCard(
  card: {
    imageUrl: string;
    title: string;
    text: string;
    buttons: FlowButton[];
  },
  values: Record<string, string>,
): PayloadCard {
  return {
    imageUrl: interpolateVariables(card.imageUrl, values).trim(),
    title: interpolateVariables(card.title, values).trim(),
    text: interpolateVariables(card.text, values).trim(),
    buttons: card.buttons.map((button) => interpolateButton(button, values)),
  };
}

function logChainLimit(runtime: FlowRuntime, chain: ChainState) {
  console.warn(
    `[flows] chained flow limit (${MAX_CHAINED_FLOW_RUNS}) reached for contact ${runtime.contact.id}`,
    {
      botId: runtime.botId,
      flows: chain.flowNames,
    },
  );
}

/** Reads `{ "order": { "id": 7 } }` with a `order.id` path. */
function jsonPath(value: unknown, path: string): unknown {
  if (!path) return value;
  let current: unknown = value;
  for (const segment of path.split(".")) {
    if (current === null || current === undefined) return undefined;
    if (Array.isArray(current)) {
      const index = Number(segment);
      if (!Number.isInteger(index) || index < 0 || index >= current.length) {
        return undefined;
      }
      current = current[index];
      continue;
    }
    if (typeof current !== "object") return undefined;
    current = (current as Record<string, unknown>)[segment];
  }
  return current;
}

function valueToText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return "";
  }
}

function parseJsonLoose(text: string): unknown {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf("{");
    const end = trimmed.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(trimmed.slice(start, end + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

/**
 * Runs one flow from its entry to the end. Run flow nodes recurse with the
 * same chain state, capped at five flow runs per visitor message/click.
 *
 * Text, buttons, quick replies, media, links, cards, carousels, lists, embeds,
 * typing delays and Run flow are executed here; the remaining logic/action
 * nodes stop the run safely until their phase.
 */
export async function runFlowById({
  flowId,
  runtime,
  chain,
  ignoreActive = false,
  useDraft = false,
  ai,
  allowAi = true,
  maxOutputTokens,
  history = [],
  startKey,
}: {
  flowId: string;
  runtime: FlowRuntime;
  chain: ChainState;
  /** Test chat runs saved flows even when the flow is switched off. */
  ignoreActive?: boolean;
  /** Test chat executes the draft copy when one exists. */
  useDraft?: boolean;
  /** AI service for AI nodes (absent in flows without one). */
  ai?: AiService;
  /** False at the free cap: AI nodes stop safely. */
  allowAi?: boolean;
  maxOutputTokens?: number;
  /** Recent conversation for AI nodes with "Include recent conversation". */
  history?: AiHistoryMessage[];
  /** Start at a specific node instead of the flow's entry (post-checkout node targets). */
  startKey?: string | null;
}): Promise<FlowEngineResult> {
  if (chain.count >= MAX_CHAINED_FLOW_RUNS) {
    if (!chain.limitReached) {
      chain.limitReached = true;
      logChainLimit(runtime, chain);
    }
    return { messages: [], traces: [], chain, error: "chain_limit" };
  }

  const flow = await db.flow.findFirst({
    where: { id: flowId, botId: runtime.botId },
    select: {
      id: true,
      name: true,
      active: true,
      entryKey: true,
      steps: {
        orderBy: [{ position: "asc" }, { createdAt: "asc" }],
        select: {
          key: true,
          type: true,
          config: true,
          nextKey: true,
          branches: true,
        },
      },
      draft: {
        select: { name: true, entryKey: true, steps: true },
      },
    },
  });

  if (!flow) {
    return {
      messages: [],
      traces: [],
      chain,
      error: "flow_missing",
    };
  }

  const draft = useDraft ? flow.draft : null;
  const flowName = draft ? draft.name : flow.name;
  const requestedStart = startKey?.trim() || null;
  const entryKey = requestedStart ?? (draft ? draft.entryKey : flow.entryKey);
  const steps = (
    draft
      ? Array.isArray(draft.steps)
        ? draft.steps
        : []
      : flow.steps
  ) as unknown as FlowStepSnapshot[];

  const trace: FlowEngineTrace = {
    flowId: flow.id,
    flowName,
    steps: [],
  };

  if (!flow.active && !ignoreActive) {
    trace.error = "This flow is inactive.";
    return { messages: [], traces: [trace], chain, error: "inactive" };
  }

  if (!entryKey || steps.length === 0) {
    trace.error = "This flow has no nodes.";
    return { messages: [], traces: [trace], chain, error: "empty" };
  }
  if (
    requestedStart &&
    !steps.some((step) => step.key === requestedStart)
  ) {
    trace.error = "The selected node no longer exists.";
    return { messages: [], traces: [trace], chain, error: "empty" };
  }

  chain.count += 1;
  chain.flowIds.push(flow.id);
  chain.flowNames.push(flowName);

  const byKey = new Map(steps.map((step) => [step.key, step]));
  const messages: FlowEngineMessage[] = [];
  const traces: FlowEngineTrace[] = [trace];
  let currentKey: string | null = entryKey;
  let guard = 0;
  /** Applied to the next message this flow emits. */
  let pendingDelayMs = 0;

  function pushMessage(
    entry: Omit<FlowEngineMessage, "delayBeforeMs">,
  ): void {
    messages.push(
      pendingDelayMs > 0
        ? { ...entry, delayBeforeMs: pendingDelayMs }
        : entry,
    );
    pendingDelayMs = 0;
  }

  async function logStepFailure(
    step: FlowStepSnapshot,
    type: BotLogType,
    message: unknown,
    level: BotLogLevel = "error",
  ): Promise<void> {
    if (runtime.isTest) return;
    await logBotEvent({
      botId: runtime.botId,
      type,
      level,
      message,
      flowId,
      flowName,
      nodeKey: step.key,
      nodeLabel: FLOW_NODE_META[step.type]?.label ?? step.type,
      contactId: runtime.contact.id,
    });
  }

  while (currentKey) {
    guard += 1;
    if (guard > MAX_STEPS_PER_FLOW) {
      trace.error = "This flow ran too many steps.";
      console.warn(`[flows] step limit reached in flow ${flow.id}`);
      break;
    }

    const targetFlowId = flowTargetId(currentKey);
    if (targetFlowId) {
      const nested = await runFlowById({
        flowId: targetFlowId,
        runtime,
        chain,
        ignoreActive,
        useDraft,
        ai,
        allowAi,
        maxOutputTokens,
        history,
      });

      if (nested.messages.length > 0 && pendingDelayMs > 0) {
        const [first, ...rest] = nested.messages;
        messages.push({
          ...first,
          delayBeforeMs: (first.delayBeforeMs ?? 0) + pendingDelayMs,
        });
        messages.push(...rest);
        pendingDelayMs = 0;
      } else {
        messages.push(...nested.messages);
      }
      traces.push(...nested.traces);

      if (nested.error) {
        trace.error =
          nested.error === "chain_limit"
            ? `Flow chain limit (${MAX_CHAINED_FLOW_RUNS}) reached.`
            : "A Condition node could not run its target flow.";
        break;
      }

      // Jumping to another flow ends the current flow's branch.
      currentKey = null;
      continue;
    }

    const step = byKey.get(currentKey);
    if (!step) {
      trace.error = "A node points to a node that no longer exists.";
      break;
    }

    trace.steps.push({ key: step.key, type: step.type });
    const values = runtimeVariables(runtime);

    if (step.type === "text") {
      const text = interpolateVariables(
        typeof step.config.text === "string" ? step.config.text : "",
        values,
      ).trim();

      if (!text) {
        trace.error = "A Text node has no text.";
        break;
      }

      pushMessage({
        stepKey: step.key,
        text,
        payload: textPayload(text),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "buttons" || step.type === "quick_replies") {
      const config =
        step.type === "buttons"
          ? readButtonsConfig(step.config)
          : readQuickRepliesConfig(step.config);
      const rawButtons =
        step.type === "buttons"
          ? readButtonsConfig(step.config).buttons
          : readQuickRepliesConfig(step.config).replies;

      if (rawButtons.length === 0) {
        trace.error =
          step.type === "buttons"
            ? "A Buttons node has no buttons."
            : "A Quick replies node has no replies.";
        break;
      }

      const text = interpolateVariables(config.text, values).trim();
      const buttons = rawButtons.map((button) =>
        interpolateButton(button, values),
      );

      const labels = buttons.map((button) => button.label).join(" · ");
      pushMessage({
        stepKey: step.key,
        // History/AI text includes the choices; the widget renders the payload.
        text: text ? `${text}\n\n${labels}` : labels,
        payload:
          step.type === "buttons"
            ? buttonsPayload(text, buttons)
            : quickRepliesPayload(text, buttons),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (isMediaNodeType(step.type)) {
      const config = readMediaConfig(step.config);
      const url = interpolateVariables(config.url, values).trim();
      const caption = interpolateVariables(config.caption, values).trim();
      const fileName = interpolateVariables(config.fileName, values).trim();

      if (!isAcceptableMediaUrl(url)) {
        trace.error = `A ${MEDIA_NODE_LABELS[step.type]} node has no valid file or URL.`;
        break;
      }

      // Uploaded files keep their original name and byte size beside the
      // generated storage name; use them instead of the UUID URL.
      const uploadInfo = await uploadInfoForUrl(runtime.botId, url);
      const displayFileName = uploadInfo?.name || fileName;

      pushMessage({
        stepKey: step.key,
        text: caption || displayFileName || MEDIA_NODE_LABELS[step.type],
        payload: mediaPayload(step.type, url, caption, displayFileName, {
          ...(uploadInfo?.size ? { fileSize: uploadInfo.size } : {}),
        }),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "link") {
      const config = readLinkConfig(step.config);
      const url = interpolateVariables(config.url, values).trim();
      const title = interpolateVariables(config.title, values).trim();
      const description = interpolateVariables(
        config.description,
        values,
      ).trim();
      const imageUrl = interpolateVariables(config.imageUrl, values).trim();
      const text = interpolateVariables(config.text, values).trim();

      if (!isHttpUrl(url)) {
        trace.error = "A Link node has no valid URL.";
        break;
      }

      pushMessage({
        stepKey: step.key,
        text: text || title || url,
        payload: linkPayload({
          text,
          url,
          title,
          description,
          imageUrl: isAcceptableMediaUrl(imageUrl) ? imageUrl : "",
        }),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "card") {
      const card = interpolateCard(readCardConfig(step.config), values);
      if (!card.title) {
        trace.error = "A Card node has no title.";
        break;
      }
      if (card.imageUrl && !isAcceptableMediaUrl(card.imageUrl)) {
        card.imageUrl = "";
      }

      const cardLabels = card.buttons
        .map((button) => button.label)
        .join(" · ");
      pushMessage({
        stepKey: step.key,
        text: cardLabels ? `${card.title}\n\n${cardLabels}` : card.title,
        payload: cardPayload(card),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "carousel") {
      const config = readCarouselConfig(step.config);
      const cards = config.cards.map((card) =>
        interpolateCard(card, values),
      );
      if (cards.length === 0) {
        trace.error = "A Carousel node has no cards.";
        break;
      }
      if (cards.some((card) => !card.title)) {
        trace.error = "A Carousel node has a card without a title.";
        break;
      }
      for (const card of cards) {
        if (card.imageUrl && !isAcceptableMediaUrl(card.imageUrl)) {
          card.imageUrl = "";
        }
      }

      const carouselLabels = cards
        .flatMap((card) => card.buttons.map((button) => button.label))
        .join(" · ");
      const carouselTitle = cards[0]?.title || "Carousel";
      pushMessage({
        stepKey: step.key,
        text: carouselLabels
          ? `${carouselTitle}\n\n${carouselLabels}`
          : carouselTitle,
        payload: carouselPayload(cards),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "list") {
      const config = readListConfig(step.config);
      const header = interpolateVariables(config.header, values).trim();
      const text = interpolateVariables(config.text, values).trim();
      const items = config.items.map((item) => ({
        title: interpolateVariables(item.title, values).trim(),
        text: interpolateVariables(item.text, values).trim(),
        imageUrl: interpolateVariables(item.imageUrl, values).trim(),
      }));

      if (items.length === 0) {
        trace.error = "A List node has no items.";
        break;
      }
      if (items.some((item) => !item.title)) {
        trace.error = "A List node has an item without a title.";
        break;
      }
      for (const item of items) {
        if (item.imageUrl && !isAcceptableMediaUrl(item.imageUrl)) {
          item.imageUrl = "";
        }
      }

      pushMessage({
        stepKey: step.key,
        text: header || text || items[0]?.title || "List",
        payload: listPayload({ header, text, items }),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "embed") {
      const config = readEmbedConfig(step.config);
      const url =
        config.mode === "url"
          ? interpolateVariables(config.url, values).trim()
          : "";
      const html =
        config.mode === "html"
          ? interpolateVariables(config.html, values)
          : "";
      const embedUrl = url ? safeEmbedUrl(url) : null;

      if (config.mode === "url" && !embedUrl) {
        trace.error = "An Embed node has no valid page URL.";
        break;
      }
      if (config.mode === "html" && !html.trim()) {
        trace.error = "An Embed node has no HTML.";
        break;
      }

      pushMessage({
        stepKey: step.key,
        text: "Embedded content",
        payload: embedPayload({
          url: embedUrl ?? "",
          html,
          height: config.height,
        }),
      });
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "typing_delay") {
      const seconds = readTypingDelayConfig(step.config).seconds;
      const remaining = Math.max(
        0,
        MAX_TOTAL_TYPING_DELAY_MS - chain.delayedMs,
      );
      const wait = Math.min(Math.round(seconds * 1_000), remaining);
      if (wait > 0) {
        chain.delayedMs += wait;
        pendingDelayMs += wait;
      }
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "condition") {
      const rules = step.branches?.rules ?? [];
      const matching = rules.find((rule) => conditionMatches(rule, values));
      currentKey = matching
        ? matching.next || null
        : (step.branches?.else ?? null);
      continue;
    }

    if (step.type === "set_variable") {
      const config = readSetVariableConfig(step.config);
      const target = config.variable.trim();
      if (!target) {
        trace.error = "A Set variable node has no target variable.";
        break;
      }

      let nextValue = "";
      if (config.mode === "variable") {
        nextValue = values[config.source.trim()] ?? "";
      } else {
        const expanded = interpolateVariables(config.value, values);
        nextValue =
          config.mode === "formula" ? evaluateFormula(expanded) : expanded;
      }

      await writeRuntimeVariable(runtime, target, nextValue);
      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "ai") {
      const config = readAiNodeConfig(step.config);
      const prompt = interpolateVariables(config.prompt, values).trim();
      const fields = config.fields;

      let failure: string | null = null;

      if (!prompt) {
        failure = "An AI node has no prompt.";
      } else if (!ai || !allowAi) {
        failure = "AI steps are not available right now.";
        await logStepFailure(
          step,
          !allowAi ? "free_limit" : "ai_key",
          !allowAi
            ? "The monthly free AI reply limit was reached, so the AI node could not run."
            : "AI is not connected for this chatbot.",
          "warning",
        );
      } else {
        const fieldSchema = (field: (typeof fields)[number]) => {
          if (field.type === "number") return { type: "number" };
          if (field.type === "yes_no") return { type: "boolean" };
          if (field.type === "choice") {
            return {
              type: "string",
              enum:
                field.choices.length > 0
                  ? field.choices
                  : ["yes", "no"],
            };
          }
          return { type: "string" };
        };

        const schema = {
          type: "object",
          properties: Object.fromEntries(
            fields.map((field) => [field.key, fieldSchema(field)]),
          ),
          required: fields.map((field) => field.key),
          additionalProperties: false,
        };

        const fieldHints = fields
          .map((field) => {
            const allowed =
              field.type === "choice" && field.choices.length > 0
                ? ` Allowed values: ${field.choices.join(", ")}.`
                : "";
            const kind =
              field.type === "number"
                ? "number"
                : field.type === "yes_no"
                  ? "yes/no boolean"
                  : "text";
            return `${field.key}${field.name ? ` (${field.name})` : ""}: ${kind}.${
              field.description ? ` ${field.description}` : ""
            }${allowed}`;
          })
          .join(" ");

        const stepInstruction =
          config.mode === "fields"
            ? [
                "You are executing one step of a chatbot flow.",
                "Follow the instruction exactly and return only a JSON object.",
                fieldHints,
                "Use the exact keys and types. No markdown, no commentary.",
              ].join(" ")
            : [
                "You are executing one step of a chatbot flow.",
                "Follow the instruction exactly and reply with the result only.",
                "Do not add commentary or quotation marks around the result.",
              ].join(" ");
        const systemInstruction = [runtime.instructions.trim(), stepInstruction]
          .filter(Boolean)
          .join("\n\n");

        const chatHistory: AiHistoryMessage[] = config.includeHistory
          ? [...history.slice(-20), { role: "user", content: prompt }]
          : [{ role: "user", content: prompt }];

        try {
          const reply = await ai.chat({
            systemInstruction,
            history: chatHistory,
            ...(maxOutputTokens ? { maxOutputTokens } : {}),
            ...(config.mode === "fields"
              ? {
                  responseSchema: {
                    name: "flow_ai_fields",
                    schema,
                  },
                }
              : {}),
          });

          chain.aiCalls += 1;
          chain.tokensIn += reply.tokensIn;
          chain.tokensOut += reply.tokensOut;

          if (config.mode === "text") {
            if (!config.variable) {
              failure = "An AI node has no output variable.";
            } else {
              await writeRuntimeVariable(
                runtime,
                config.variable,
                reply.text.trim(),
              );
            }
          } else {
            const parsed = parseJsonLoose(reply.text);
            if (
              !parsed ||
              typeof parsed !== "object" ||
              Array.isArray(parsed)
            ) {
              failure = "An AI node did not return valid fields.";
            } else {
              const record = parsed as Record<string, unknown>;
              for (const field of fields) {
                if (!field.variable) continue;
                const raw = record[field.key];
                let text = valueToText(raw);
                if (field.type === "yes_no") {
                  text =
                    raw === true ? "yes" : raw === false ? "no" : text;
                } else if (field.type === "choice") {
                  if (
                    field.choices.length > 0 &&
                    !field.choices.includes(text)
                  ) {
                    failure = `An AI node returned a value outside “${field.name || field.key}”.`;
                    break;
                  }
                }
                await writeRuntimeVariable(runtime, field.variable, text);
              }
            }
          }
        } catch (error) {
          console.error(
            "[flows] AI node failed:",
            error instanceof Error ? error.message : "unknown error",
          );
          await logStepFailure(
            step,
            "ai_key",
            `AI node failed: ${
              error instanceof Error ? error.message : "unknown error"
            }`,
          );
          failure = "An AI node could not finish.";
        }
      }

      if (failure) {
        const errorTarget = step.branches?.error ?? null;
        if (errorTarget) {
          currentKey = errorTarget;
          continue;
        }
        trace.error = failure;
        break;
      }

      currentKey = step.branches?.success ?? null;
      continue;
    }

    if (step.type === "api_request") {
      const config = readApiRequestConfig(step.config);

      let result;
      try {
        result = await executeApiRequest(config, values);
      } catch (error) {
        console.error(
          "[flows] API request failed:",
          error instanceof Error ? error.message : "unknown error",
        );
        await logStepFailure(
          step,
          "api_request",
          error instanceof Error ? error.message : "An API request failed.",
        );
        const errorTarget = step.branches?.error ?? null;
        if (errorTarget) {
          currentKey = errorTarget;
          continue;
        }
        trace.error = "An API request failed.";
        break;
      }

      if (!result.ok) {
        await logStepFailure(
          step,
          "api_request",
          `API request failed with HTTP ${result.status}${
            result.statusText ? ` ${result.statusText}` : ""
          }.`,
        );
      }

      if (config.responseVariable) {
        await writeRuntimeVariable(
          runtime,
          config.responseVariable,
          result.text,
        );
      }

      for (const mapping of config.mappings) {
        const variable = mapping.variable.trim();
        if (!variable) continue;
        const source = mapping.source.trim();
        const mapped = source
          ? valueToText(jsonPath(result.json, source))
          : result.text;
        await writeRuntimeVariable(runtime, variable, mapped);
      }

      currentKey = result.ok
        ? (step.branches?.success ?? null)
        : (step.branches?.error ?? null);
      continue;
    }

    if (step.type === "update_contact") {
      const config = readUpdateContactConfig(step.config);
      for (const entry of config.values) {
        if (!entry.field) continue;
        await writeRuntimeVariable(
          runtime,
          entry.field,
          interpolateVariables(entry.value, values),
        );
      }

      if (config.addTags.length > 0 || config.removeTags.length > 0) {
        const current = await db.contact.findUnique({
          where: { id: runtime.contact.id },
          select: { tags: true },
        });
        const remove = new Set(
          config.removeTags.map((tag) => tag.toLowerCase()),
        );
        const tags = (current?.tags ?? []).filter(
          (tag) => !remove.has(tag.toLowerCase()),
        );
        for (const tag of config.addTags) {
          const value = tag.trim();
          if (
            value &&
            !tags.some(
              (existing) => existing.toLowerCase() === value.toLowerCase(),
            )
          ) {
            tags.push(value);
          }
        }
        await db.contact.update({
          where: { id: runtime.contact.id },
          data: { tags },
        });
        runtime.contactUpdated = true;
      }

      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "send_email") {
      const config = readSendEmailConfig(step.config);
      const to =
        config.to === "owner"
          ? runtime.ownerEmail
          : config.to === "contact"
            ? runtime.contact.email
            : interpolateVariables(config.customEmail, values).trim();
      const subject = interpolateVariables(config.subject, values).trim();
      const body = interpolateVariables(config.body, values).trim();

      if (to && subject && body && !runtime.isTest) {
        try {
          const sent = await sendFlowEmail({ to, subject, text: body });
          if (!sent.delivered) {
            await logStepFailure(
              step,
              "email",
              "The flow email was not sent because SMTP is not configured.",
              "warning",
            );
          }
        } catch (error) {
          console.error(
            "[flows] Send email failed:",
            error instanceof Error ? error.message : "unknown error",
          );
          await logStepFailure(
            step,
            "email",
            `Could not send the flow email: ${
              error instanceof Error ? error.message : "unknown error"
            }`,
          );
        }
      }

      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "handoff") {
      const config = readHandoffConfig(step.config);
      const message = handoffMessageWithOfflineNotice(
        interpolateVariables(config.message, values).trim(),
        runtime.isOpen,
      );

      await db.contact.update({
        where: { id: runtime.contact.id },
        data: { handoffAt: new Date() },
      });
      runtime.contactUpdated = true;

      if (message) {
        pushMessage({
          stepKey: step.key,
          text: message,
          payload: textPayload(message),
        });
      }

      if (config.notifyOwner && runtime.ownerEmail && !runtime.isTest) {
        const name =
          [runtime.contact.firstName, runtime.contact.lastName]
            .filter(Boolean)
            .join(" ") || "A visitor";
        try {
          const sent = await sendFlowEmail({
            to: runtime.ownerEmail,
            subject: `Conversation handed off — ${runtime.botName}`,
            text: [
              `${name} asked for a human in “${runtime.botName}”.`,
              runtime.contact.email ? `Email: ${runtime.contact.email}` : "",
              runtime.contact.phone ? `Phone: ${runtime.contact.phone}` : "",
              runtime.isOpen
                ? "The bot is paused for this visitor until a human replies."
                : "Requested outside business hours — the team is currently offline. The bot is paused until a human replies.",
            ]
              .filter(Boolean)
              .join("\n"),
          });
          if (!sent.delivered) {
            await logStepFailure(
              step,
              "email",
              "The handoff notification email was not sent because SMTP is not configured.",
              "warning",
            );
          }
        } catch (error) {
          console.error(
            "[flows] Handoff notification failed:",
            error instanceof Error ? error.message : "unknown error",
          );
          await logStepFailure(
            step,
            "email",
            `Could not send the handoff notification email: ${
              error instanceof Error ? error.message : "unknown error"
            }`,
          );
        }
      }

      // Handoff has no outgoing connections: the conversation is human-only.
      currentKey = null;
      continue;
    }

    if (step.type === "stripe_checkout") {
      if (runtime.isTest) {
        trace.error = "Stripe checkout is disabled in test chat.";
        break;
      }

      const config = readStripeCheckoutConfig(step.config);
      const priceId = interpolateVariables(config.priceId, values).trim();

      const key = await botStripeKey(runtime.botId);
      if (!key) {
        await logStepFailure(
          step,
          "stripe_key",
          "Stripe is not connected for this chatbot.",
          "warning",
        );
        trace.error = "Connect Stripe in the Connections tab first.";
        break;
      }

      let session;
      try {
        session = await createCheckoutSession(key, {
          priceId,
          customerEmail: runtime.contact.email,
          metadata: {
            botId: runtime.botId,
            contactId: runtime.contact.id,
            flowId: flow.id,
            nodeKey: step.key,
          },
        });
      } catch (error) {
        console.error(
          "[flows] Stripe checkout failed:",
          error instanceof Error ? error.message : "unknown error",
        );
        await logStepFailure(
          step,
          "stripe_key",
          `Stripe could not create the checkout: ${
            error instanceof Error ? error.message : "unknown error"
          }`,
        );
        trace.error = "Stripe could not create the checkout.";
        break;
      }

      try {
        await db.stripeCheckoutSession.create({
          data: {
            id: session.id,
            botId: runtime.botId,
            contactId: runtime.contact.id,
            flowId: flow.id,
            nodeKey: step.key,
          },
        });
      } catch (error) {
        // The webhook still works from session metadata; only /pay/cancel needs
        // this mapping, so do not break the visitor's checkout link.
        console.error(
          "[flows] Could not record Stripe checkout session:",
          error instanceof Error ? error.message : "unknown error",
        );
      }

      const label = interpolateVariables(config.buttonLabel, values).trim();
      const message = interpolateVariables(config.message, values).trim();
      pushMessage({
        stepKey: step.key,
        text: message ? `${message}\n\n${label || "Pay now"}` : label || "Pay now",
        payload: buttonsPayload(message, [
          {
            label: label || "Pay now",
            action: { type: "url", url: session.url },
          },
        ]),
      });

      currentKey = step.nextKey;
      continue;
    }

    if (step.type === "run_flow") {
      const targetId =
        typeof step.config.flowId === "string"
          ? step.config.flowId.trim()
          : "";
      if (!targetId) {
        trace.error = "Run flow has no target flow.";
        break;
      }

      const nested = await runFlowById({
        flowId: targetId,
        runtime,
        chain,
        ignoreActive,
        useDraft,
        ai,
        allowAi,
        maxOutputTokens,
        history,
      });

      if (nested.messages.length > 0 && pendingDelayMs > 0) {
        const [first, ...rest] = nested.messages;
        messages.push({
          ...first,
          delayBeforeMs: (first.delayBeforeMs ?? 0) + pendingDelayMs,
        });
        messages.push(...rest);
        pendingDelayMs = 0;
      } else {
        messages.push(...nested.messages);
      }
      traces.push(...nested.traces);

      if (nested.error) {
        trace.error =
          nested.error === "chain_limit"
            ? `Flow chain limit (${MAX_CHAINED_FLOW_RUNS}) reached.`
            : "A Run flow node could not start its flow.";
        break;
      }

      currentKey = step.nextKey;
      continue;
    }

    trace.error = `“${step.type}” nodes are not available yet.`;
    break;
  }

  return {
    messages,
    traces,
    chain,
    ...(trace.error ? { error: trace.error } : {}),
  };
}
