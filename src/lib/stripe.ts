import "server-only";

import { createHmac, timingSafeEqual } from "node:crypto";

import { appBaseUrl } from "@/lib/app-url";
import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/secrets";

const STRIPE_API = "https://api.stripe.com/v1";
const TIMEOUT_MS = 15_000;

export const STRIPE_WEBHOOK_EVENTS = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
] as const;

/** Stripe's recommended timestamp tolerance for webhook signatures. */
const WEBHOOK_TOLERANCE_SECONDS = 300;

export class StripeError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "StripeError";
    this.status = status;
  }
}

async function stripeRequest(
  path: string,
  key: string,
  init: RequestInit = {},
): Promise<unknown> {
  const response = await fetch(`${STRIPE_API}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${key}`,
      ...(init.body
        ? { "Content-Type": "application/x-www-form-urlencoded" }
        : {}),
    },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  const data = (await response.json().catch(() => null)) as {
    error?: { message?: string };
  } | null;

  if (!response.ok) {
    throw new StripeError(
      data?.error?.message || `Stripe answered with ${response.status}.`,
      response.status,
    );
  }
  return data;
}

export type StripePriceRow = {
  id: string;
  nickname: string;
  unitAmount: number | null;
  currency: string;
  productName: string;
};

function productName(product: unknown, fallback: string): string {
  if (product && typeof product === "object") {
    const record = product as Record<string, unknown>;
    if (typeof record.name === "string" && record.name.trim()) {
      return record.name;
    }
  }
  return fallback;
}

/** Proves the key can list prices (the permission the Stripe node needs). */
export async function validateStripeKey(key: string): Promise<void> {
  await stripeRequest("/prices?limit=1&currency=eur", key);
}

export async function listEurPrices(key: string): Promise<StripePriceRow[]> {
  const params = new URLSearchParams({
    active: "true",
    currency: "eur",
    limit: "100",
    "expand[]": "data.product",
  });
  const data = (await stripeRequest(`/prices?${params.toString()}`, key)) as {
    data?: Array<{
      id?: string;
      nickname?: string | null;
      unit_amount?: number | null;
      currency?: string;
      product?: unknown;
    }>;
  } | null;

  return (data?.data ?? []).flatMap((price) => {
    if (!price.id) return [];
    return [
      {
        id: price.id,
        nickname: price.nickname ?? "",
        unitAmount: price.unit_amount ?? null,
        currency: price.currency ?? "eur",
        productName: productName(price.product, price.id),
      },
    ];
  });
}

/** Public webhook endpoint URL for one bot, always built from APP_URL. */
export function stripeWebhookUrl(botId: string): string {
  return `${appBaseUrl()}/api/stripe/webhook/${encodeURIComponent(botId)}`;
}

export async function createStripeWebhookEndpoint(
  key: string,
  url: string,
): Promise<{ id: string; secret: string }> {
  const params = new URLSearchParams({
    url,
    description: "FusionBot checkout confirmation",
  });
  for (const event of STRIPE_WEBHOOK_EVENTS) {
    params.append("enabled_events[]", event);
  }

  const data = (await stripeRequest("/webhook_endpoints", key, {
    method: "POST",
    body: params.toString(),
  })) as { id?: string; secret?: string } | null;

  if (!data?.id || !data.secret) {
    throw new StripeError("Stripe did not return a webhook signing secret.");
  }
  return { id: data.id, secret: data.secret };
}

export async function deleteStripeWebhookEndpoint(
  key: string,
  endpointId: string,
): Promise<void> {
  try {
    await stripeRequest(
      `/webhook_endpoints/${encodeURIComponent(endpointId)}`,
      key,
      { method: "DELETE" },
    );
  } catch (error) {
    // Already removed in Stripe: nothing left to delete.
    if (error instanceof StripeError && error.status === 404) return;
    throw error;
  }
}

export type StripeCheckoutSession = {
  id: string;
  payment_status?: string | null;
  amount_total?: number | null;
  currency?: string | null;
  metadata?: Record<string, string> | null;
};

export async function retrieveCheckoutSession(
  key: string,
  sessionId: string,
): Promise<StripeCheckoutSession> {
  const data = (await stripeRequest(
    `/checkout/sessions/${encodeURIComponent(sessionId)}`,
    key,
  )) as StripeCheckoutSession | null;
  if (!data?.id) {
    throw new StripeError("Stripe did not return the checkout session.", 404);
  }
  return data;
}

export type CheckoutInput = {
  priceId: string;
  customerEmail?: string | null;
  metadata: {
    botId: string;
    contactId: string;
    flowId: string;
    nodeKey: string;
  };
};

export async function createCheckoutSession(
  key: string,
  input: CheckoutInput,
): Promise<{ id: string; url: string }> {
  const base = appBaseUrl();
  const params = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": input.priceId,
    "line_items[0][quantity]": "1",
    success_url: `${base}/pay/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${base}/pay/cancel?session_id={CHECKOUT_SESSION_ID}`,
    "metadata[botId]": input.metadata.botId,
    "metadata[contactId]": input.metadata.contactId,
    "metadata[flowId]": input.metadata.flowId,
    "metadata[nodeKey]": input.metadata.nodeKey,
  });
  if (input.customerEmail) {
    params.set("customer_email", input.customerEmail);
  }

  const data = (await stripeRequest("/checkout/sessions", key, {
    method: "POST",
    body: params.toString(),
  })) as { id?: string; url?: string } | null;

  if (!data?.id || !data.url) {
    throw new StripeError("Stripe did not return a checkout URL.");
  }
  return { id: data.id, url: data.url };
}

/**
 * Verifies a `Stripe-Signature` header against the endpoint's signing secret.
 * Supports multiple v1 signatures and rejects stale timestamps.
 */
export function verifyStripeWebhookSignature(
  payload: string,
  header: string | null | undefined,
  secret: string,
): boolean {
  if (!header || !secret) return false;

  let timestamp: string | null = null;
  const signatures: string[] = [];
  for (const part of header.split(",")) {
    const trimmed = part.trim();
    const separator = trimmed.indexOf("=");
    if (separator <= 0) continue;
    const name = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim();
    if (name === "t") timestamp = value;
    else if (name === "v1") signatures.push(value);
  }

  if (!timestamp || !/^\d+$/.test(timestamp) || signatures.length === 0) {
    return false;
  }

  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt)) return false;
  if (Math.abs(Date.now() / 1000 - sentAt) > WEBHOOK_TOLERANCE_SECONDS) {
    return false;
  }

  const expected = createHmac("sha256", secret)
    .update(`${timestamp}.${payload}`, "utf8")
    .digest("hex");
  const expectedBuffer = Buffer.from(expected, "utf8");

  return signatures.some((signature) => {
    if (!/^[0-9a-fA-F]+$/.test(signature)) return false;
    const candidate = Buffer.from(signature.toLowerCase(), "utf8");
    return (
      candidate.length === expectedBuffer.length &&
      timingSafeEqual(candidate, expectedBuffer)
    );
  });
}

/** Decrypted Stripe key for a bot, or null when Connections has no key. */
export async function botStripeKey(botId: string): Promise<string | null> {
  const row = await db.bot.findUnique({
    where: { id: botId },
    select: { stripeSecretKey: true },
  });
  if (!row?.stripeSecretKey) return null;
  try {
    return decryptSecret(row.stripeSecretKey);
  } catch {
    return null;
  }
}
