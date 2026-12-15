import "server-only";

import { db } from "@/lib/db";
import { decryptSecret } from "@/lib/secrets";

const STRIPE_API = "https://api.stripe.com/v1";
const TIMEOUT_MS = 15_000;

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

export type CheckoutInput = {
  priceId: string;
  successUrl: string;
  cancelUrl: string;
  customerEmail?: string | null;
};

export async function createCheckoutSession(
  key: string,
  input: CheckoutInput,
): Promise<{ id: string; url: string }> {
  const params = new URLSearchParams({
    mode: "payment",
    "line_items[0][price]": input.priceId,
    "line_items[0][quantity]": "1",
    success_url: input.successUrl,
    cancel_url: input.cancelUrl,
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
