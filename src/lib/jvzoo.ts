import { createHash, timingSafeEqual } from "node:crypto";

import type { PlanId } from "@/lib/plans";

/**
 * JVZoo JVZIPN payload, as documented at
 * https://jvzoo.zendesk.com/hc/en-us/articles/206456857
 *
 * `ctransaction` is the *action* (SALE, BILL, RFND, CGBK, CANCEL-REBILL, ...)
 * and `ctransreceipt` is the JVZoo payment/transaction id.
 */
export type JvzooPayload = Record<string, string>;

export const JVZOO_ACTIONS = [
  "SALE",
  "BILL",
  "RFND",
  "CGBK",
  "INSF",
  "CANCEL-REBILL",
  "UNCANCEL-REBILL",
] as const;

/**
 * Official JVZIPN cipher (see the PHP reference implementation):
 * remove `cverify`, sort the remaining field names, join every value with a
 * trailing "|", append the secret key, SHA-1 it, then compare the first 8
 * uppercase hex characters.
 */
export function jvzooSignature(payload: JvzooPayload, secret: string): string {
  const pop = Object.keys(payload)
    .filter((key) => key !== "cverify")
    .sort()
    .map((key) => `${payload[key] ?? ""}|`)
    .join("");

  return createHash("sha1")
    .update(`${pop}${secret}`, "utf8")
    .digest("hex")
    .slice(0, 8)
    .toUpperCase();
}

export function verifyJvzooSignature(
  payload: JvzooPayload,
  secret: string,
): boolean {
  const received = (payload.cverify ?? "").trim().toUpperCase();
  if (!received) return false;

  const expected = jvzooSignature(payload, secret);
  if (received.length !== expected.length) return false;

  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}

/**
 * Stable idempotency key for one JVZoo notification.
 *
 * JVZoo re-POSTs the exact same body until it gets a 200, so hashing every
 * field except `cverify` (which is derived from the fields) identifies a
 * retry. A later refund or re-instated sale has a different `ctransaction`
 * and/or `ctranstime`, so it gets its own key.
 */
export function jvzooEventKey(payload: JvzooPayload): string {
  const canonical = Object.keys(payload)
    .filter((key) => key !== "cverify")
    .sort()
    .map((key) => `${key}=${payload[key] ?? ""}`)
    .join("&");

  return `jvz1:${createHash("sha256").update(canonical, "utf8").digest("hex")}`;
}

export function planForProduct(productId: string | undefined): PlanId | null {
  const id = productId?.trim();
  if (!id) return null;

  for (const plan of ["plan1", "plan2", "plan3"] as const) {
    const envKey =
      plan === "plan1"
        ? "JVZ_PLAN1_ID"
        : plan === "plan2"
          ? "JVZ_PLAN2_ID"
          : "JVZ_PLAN3_ID";

    if (process.env[envKey]?.trim() === id) return plan;
  }

  return null;
}

/** Product ids are configured with env vars; keep them out of the client. */
export function jvzooProductConfig(): Record<PlanId, string | null> {
  return {
    plan1: process.env.JVZ_PLAN1_ID?.trim() || null,
    plan2: process.env.JVZ_PLAN2_ID?.trim() || null,
    plan3: process.env.JVZ_PLAN3_ID?.trim() || null,
  };
}

export function normalizeJvzooPayload(
  values: Iterable<[string, unknown]>,
): JvzooPayload {
  const payload: JvzooPayload = {};

  for (const [key, value] of values) {
    if (typeof value === "string") {
      payload[key] = value;
    }
  }

  return payload;
}
