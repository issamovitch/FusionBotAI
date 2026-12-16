import "server-only";

import { resolveBotAi } from "@/lib/ai/bot";
import { FREE_REPLY_MAX_OUTPUT_TOKENS } from "@/lib/ai/free-usage";
import { currentFreeUsage, recordBotFreeReply } from "@/lib/ai/usage";
import { logBotEvent } from "@/lib/bot-logs";
import { db } from "@/lib/db";
import { readStripeCheckoutConfig } from "@/lib/flows/action-config";
import {
  resolveCheckoutTarget,
  type CheckoutTarget,
} from "@/lib/flows/checkout-targets";
import { newChainState, runFlowById } from "@/lib/flows/engine";
import { persistFlowMessages } from "@/lib/flows/messages";
import { loadFlowRuntime } from "@/lib/flows/runtime-variables";
import { broadcastContactsChanged } from "@/lib/realtime/events";
import {
  botStripeKey,
  retrieveCheckoutSession,
  type StripeCheckoutSession,
} from "@/lib/stripe";

export type CheckoutFlowRefs = {
  afterPayment: CheckoutTarget | null;
  cancelled: CheckoutTarget | null;
};

/**
 * Reads the live Checkout node referenced by a session's metadata to find the
 * configured "After payment" / "If cancelled" target node or flow.
 */
export async function checkoutFlowRefs({
  botId,
  flowId,
  nodeKey,
}: {
  botId: string;
  flowId: string;
  nodeKey: string;
}): Promise<CheckoutFlowRefs | null> {
  if (!flowId || !nodeKey) return null;

  const [step, flowSteps, flows] = await Promise.all([
    db.flowStep.findFirst({
      where: {
        flowId,
        key: nodeKey,
        flow: { botId },
      },
      select: { type: true, config: true },
    }),
    db.flowStep.findMany({
      where: { flowId, flow: { botId } },
      select: { key: true },
    }),
    db.flow.findMany({
      where: { botId },
      select: { id: true },
    }),
  ]);
  if (!step || step.type !== "stripe_checkout") return null;

  const config = readStripeCheckoutConfig(step.config);
  const stepKeys = new Set(flowSteps.map((entry) => entry.key));
  const resolve = (value: string): CheckoutTarget | null => {
    const result = resolveCheckoutTarget({
      value,
      currentFlowId: flowId,
      nodeKey,
      stepKeys,
      flows,
    });
    return result.ok ? result.target : null;
  };

  return {
    afterPayment: resolve(config.afterPaymentFlowId),
    cancelled: resolve(config.cancelledFlowId),
  };
}

function formatCheckoutAmount(amountTotal: number | null | undefined): string {
  if (typeof amountTotal !== "number" || !Number.isFinite(amountTotal)) {
    return "";
  }
  return (amountTotal / 100).toFixed(2);
}

export function checkoutFlowVariables(
  session: Pick<StripeCheckoutSession, "amount_total" | "currency">,
  status: "paid" | "failed" | "cancelled",
): Record<string, string> {
  return {
    payment_status: status,
    payment_amount: formatCheckoutAmount(session.amount_total),
    payment_currency: (session.currency ?? "").trim().toUpperCase(),
  };
}

/**
 * Runs a confirmation flow in an existing contact's conversation and stores
 * each assistant message with the normal live broadcast to the widget and
 * dashboard contact page.
 */
export async function runPostCheckoutFlow({
  botId,
  contactId,
  flowId,
  startKey,
  variables,
  logPrefix,
}: {
  botId: string;
  contactId: string;
  flowId: string;
  /** Set when the target is a node of the same flow. */
  startKey?: string | null;
  variables: Record<string, string>;
  logPrefix: string;
}): Promise<void> {
  if (!flowId) return;

  const bot = await db.bot.findUnique({
    where: { id: botId },
    select: {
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
      agency: { select: { email: true } },
    },
  });
  if (!bot) {
    console.warn(`[${logPrefix}] Chatbot not found for post-checkout flow.`);
    return;
  }

  const contact = await db.contact.findFirst({
    where: { id: contactId, botId },
    select: {
      id: true,
      botId: true,
      channel: true,
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      avatarUrl: true,
      country: true,
    },
  });
  if (!contact) {
    console.warn(`[${logPrefix}] Contact not found for post-checkout flow.`);
    return;
  }

  const botAi = resolveBotAi(bot);
  const now = new Date();
  const freeUsage =
    botAi.access === "free"
      ? await currentFreeUsage({ id: bot.id, createdAt: bot.createdAt }, now)
      : null;
  const freeLimitReached = Boolean(freeUsage?.limitReached);
  const maxOutputTokens =
    botAi.access === "free"
      ? Math.min(bot.maxOutputTokens, FREE_REPLY_MAX_OUTPUT_TOKENS)
      : bot.maxOutputTokens;

  const runtime = await loadFlowRuntime({
    botId: bot.id,
    botName: bot.name,
    instructions: (bot.instructions || bot.systemPrompt || "").trim(),
    ownerEmail: bot.agency?.email ?? null,
    contact,
    isTest: false,
  });
  runtime.flowVariables = { ...variables };

  const recent = await db.message.findMany({
    where: { contactId: contact.id },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: { role: true, content: true },
  });
  const history = recent
    .slice()
    .reverse()
    .map((entry) => ({ role: entry.role, content: entry.content }));

  const result = await runFlowById({
    flowId,
    runtime,
    chain: newChainState(),
    ignoreActive: false,
    useDraft: false,
    ai: botAi.service,
    allowAi: !freeLimitReached,
    maxOutputTokens,
    history,
    startKey: startKey ?? null,
  });

  if (result.error) {
    console.warn(
      `[${logPrefix}] Post-checkout flow ${flowId} ended with ${result.error}:`,
      result.traces.at(-1)?.error ?? result.error,
    );
  }

  if (result.messages.length > 0) {
    await persistFlowMessages({
      botId: bot.id,
      contactId: contact.id,
      channel: contact.channel,
      messages: result.messages.map((message) => ({
        text: message.text,
        payload: message.payload,
        delayBeforeMs: message.delayBeforeMs,
      })),
    });
  }

  if (runtime.contactUpdated) {
    await broadcastContactsChanged({ botId: bot.id, contactId: contact.id });
  }

  const freeCalls =
    botAi.access === "free" && !freeLimitReached ? result.chain.aiCalls : 0;
  for (let call = 0; call < freeCalls; call += 1) {
    try {
      await recordBotFreeReply({
        botId: bot.id,
        botName: bot.name,
        ownerEmail: bot.agency?.email ?? null,
        createdAt: bot.createdAt,
      });
    } catch (error) {
      console.error(
        `[${logPrefix}] Could not record free reply usage:`,
        error instanceof Error ? error.message : "unknown error",
      );
    }
  }
}

function sessionMetadata(session: StripeCheckoutSession): {
  botId: string;
  contactId: string;
  flowId: string;
  nodeKey: string;
} | null {
  const metadata = session.metadata ?? {};
  const botId = (metadata.botId ?? "").trim();
  const contactId = (metadata.contactId ?? "").trim();
  const flowId = (metadata.flowId ?? "").trim();
  const nodeKey = (metadata.nodeKey ?? "").trim();
  if (!botId || !contactId || !flowId || !nodeKey) return null;
  return { botId, contactId, flowId, nodeKey };
}

/** Runs the flow selected on the Checkout node for a verified Stripe event. */
export async function handleCheckoutSessionEvent({
  botId,
  eventType,
  session,
}: {
  botId: string;
  eventType: string;
  session: StripeCheckoutSession;
}): Promise<"ignored" | "ran"> {
  const metadata = sessionMetadata(session);
  if (!metadata || metadata.botId !== botId) {
    console.warn(
      "[stripe/webhook] Checkout session metadata does not match this chatbot.",
    );
    return "ignored";
  }

  let target: CheckoutTarget | null = null;
  let variables: Record<string, string>;

  if (eventType === "checkout.session.completed") {
    // Async payment methods complete unpaid first; wait for the success event.
    if (session.payment_status !== "paid") return "ignored";
    const refs = await checkoutFlowRefs(metadata);
    target = refs?.afterPayment ?? null;
    variables = checkoutFlowVariables(session, "paid");
  } else if (eventType === "checkout.session.async_payment_succeeded") {
    const refs = await checkoutFlowRefs(metadata);
    target = refs?.afterPayment ?? null;
    variables = checkoutFlowVariables(session, "paid");
  } else if (eventType === "checkout.session.async_payment_failed") {
    const refs = await checkoutFlowRefs(metadata);
    target = refs?.cancelled ?? null;
    variables = checkoutFlowVariables(session, "failed");
  } else {
    return "ignored";
  }

  if (!target) return "ignored";

  const contact = await db.contact.findFirst({
    where: { id: metadata.contactId, botId },
    select: { id: true },
  });
  if (!contact) return "ignored";

  await runPostCheckoutFlow({
    botId,
    contactId: contact.id,
    flowId: target.flowId,
    startKey: target.kind === "node" ? target.nodeKey : null,
    variables,
    logPrefix: "stripe/webhook",
  });
  return "ran";
}

/**
 * Handles a visitor landing on /pay/cancel: looks up the bot that created the
 * session, verifies the session belongs to it with its Stripe key, then runs
 * the "If cancelled" flow once.
 */
export async function handleCheckoutCancelled(
  rawSessionId: string,
): Promise<"invalid" | "already" | "ignored" | "ran"> {
  const sessionId = rawSessionId.trim();
  if (!sessionId || sessionId.length > 255) return "invalid";

  const record = await db.stripeCheckoutSession.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      botId: true,
      contactId: true,
      flowId: true,
      nodeKey: true,
      cancelHandledAt: true,
    },
  });
  if (!record) return "invalid";
  if (record.cancelHandledAt) return "already";

  const key = await botStripeKey(record.botId);
  if (!key) return "invalid";

  let session: StripeCheckoutSession;
  try {
    session = await retrieveCheckoutSession(key, sessionId);
  } catch (error) {
    console.error(
      "[stripe/cancel] Could not verify checkout session:",
      error instanceof Error ? error.message : "unknown error",
    );
    await logBotEvent({
      botId: record.botId,
      type: "stripe_key",
      message: `Stripe could not verify a cancelled checkout: ${
        error instanceof Error ? error.message : "unknown error"
      }`,
      contactId: record.contactId,
    });
    return "invalid";
  }

  const metadata = sessionMetadata(session);
  if (
    session.id !== record.id ||
    !metadata ||
    metadata.botId !== record.botId ||
    metadata.contactId !== record.contactId ||
    metadata.flowId !== record.flowId ||
    metadata.nodeKey !== record.nodeKey
  ) {
    console.warn(
      "[stripe/cancel] Checkout session does not belong to the recorded chatbot.",
    );
    return "invalid";
  }

  // A paid session must not trigger the cancellation flow.
  if (session.payment_status === "paid") return "ignored";

  const refs = await checkoutFlowRefs({
    botId: record.botId,
    flowId: record.flowId,
    nodeKey: record.nodeKey,
  });
  const target = refs?.cancelled ?? null;
  if (!target) return "ignored";

  const claim = await db.stripeCheckoutSession.updateMany({
    where: { id: record.id, cancelHandledAt: null },
    data: { cancelHandledAt: new Date() },
  });
  if (claim.count === 0) return "already";

  try {
    await runPostCheckoutFlow({
      botId: record.botId,
      contactId: record.contactId,
      flowId: target.flowId,
      startKey: target.kind === "node" ? target.nodeKey : null,
      variables: checkoutFlowVariables(session, "cancelled"),
      logPrefix: "stripe/cancel",
    });
    return "ran";
  } catch (error) {
    // Allow a reload to retry if storing/broadcasting the messages failed.
    await db.stripeCheckoutSession
      .updateMany({
        where: { id: record.id },
        data: { cancelHandledAt: null },
      })
      .catch(() => undefined);
    console.error(
      "[stripe/cancel] Could not run cancellation flow:",
      error instanceof Error ? error.message : "unknown error",
    );
    return "ignored";
  }
}
