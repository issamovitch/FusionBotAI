import { randomBytes } from "node:crypto";

import type { Prisma } from "@prisma/client";
import { Prisma as PrismaRuntime } from "@prisma/client";
import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import {
  jvzooEventKey,
  normalizeJvzooPayload,
  planForProduct,
  verifyJvzooSignature,
  type JvzooPayload,
} from "@/lib/jvzoo";
import { hashPassword } from "@/lib/password";
import { higherPlan, hostedAiUntilFor, type PlanId } from "@/lib/plans";
import { clientIp, rateLimit } from "@/lib/request";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 16 * 1024;

type Outcome = {
  status: "processed" | "ignored";
  message: string;
  userId?: string;
  plan?: PlanId | null;
};

function json(body: Record<string, unknown>, status = 200) {
  return NextResponse.json(body, { status });
}

/**
 * Reads a JVZIPN POST. JVZoo sends `application/x-www-form-urlencoded`; JSON is
 * accepted so the dev simulator (and curl tests) can use either format.
 */
async function readPayload(request: Request): Promise<JvzooPayload> {
  const contentLength = Number(request.headers.get("content-length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    throw new Error("Payload too large");
  }

  const contentType = request.headers.get("content-type") || "";

  if (contentType.includes("application/json")) {
    const body: unknown = await request.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("Invalid payload");
    }
    return normalizeJvzooPayload(Object.entries(body));
  }

  const form = await request.formData();
  return normalizeJvzooPayload(form.entries());
}

function normalizeEmail(value: string | undefined): string | null {
  const email = value?.trim().toLowerCase() || "";
  if (!email || email.length > 255) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return null;
  return email;
}

/**
 * Hosted AI window: plan1/plan2 include 12 months, plan3 is monthly and is
 * renewed by each BILL (`hostedAiUntilFor` in lib/plans).
 */
function planSourceFor(action: string, productId: string): string {
  return productId ? `jvzoo:${action}:${productId}` : `jvzoo:${action}`;
}

async function createAgencyAccount(
  email: string,
  plan: PlanId,
  productId: string,
  action: string,
): Promise<Outcome> {
  // Placeholder account: the stored password is random and never disclosed.
  // The buyer sets a real password at /register, which checks for this SALE.
  const randomPassword = randomBytes(32).toString("base64url");
  const passwordHash = await hashPassword(randomPassword);

  const user = await db.user.create({
    data: {
      email,
      passwordHash,
      role: "agency",
      plan,
      planSource: planSourceFor(action, productId),
      hostedAiUntil: hostedAiUntilFor(plan, null),
    },
    select: { id: true, email: true },
  });

  return {
    status: "processed",
    message: `Account created on ${plan} — buyer can register at /register.`,
    userId: user.id,
    plan,
  };
}

async function upgradeAgencyAccount(
  userId: string,
  currentPlan: PlanId | null,
  currentHostedUntil: Date | null,
  plan: PlanId,
  productId: string,
  action: string,
): Promise<Outcome> {
  const effectivePlan: PlanId = higherPlan(currentPlan, plan) ?? plan;
  const planChanged = effectivePlan !== currentPlan;

  await db.user.update({
    where: { id: userId },
    data: {
      plan: effectivePlan,
      planSource: planSourceFor(action, productId),
      hostedAiUntil: hostedAiUntilFor(effectivePlan, currentHostedUntil),
      // Refresh the JWT claims only when the plan itself changed; a monthly
      // rebill should not sign the buyer out.
      ...(planChanged ? { sessionVersion: { increment: 1 } } : {}),
    },
  });

  return {
    status: "processed",
    message: planChanged
      ? `Plan updated to ${effectivePlan}.`
      : `Plan ${effectivePlan} renewed.`,
    userId,
    plan: effectivePlan,
  };
}

async function revokePlan(
  userId: string,
  action: string,
  reason: string,
): Promise<Outcome> {
  await db.user.update({
    where: { id: userId },
    data: {
      plan: null,
      planSource: `jvzoo:${action}`,
      hostedAiUntil: null,
      sessionVersion: { increment: 1 },
    },
  });

  return {
    status: "processed",
    message: reason,
    userId,
    plan: null,
  };
}

/**
 * Applies one verified notification. Returns an outcome instead of throwing for
 * expected cases (unknown product, unknown buyer) so they are logged as
 * `ignored` and JVZoo gets its 200.
 */
async function applyEvent(payload: JvzooPayload): Promise<Outcome> {
  const action = (payload.ctransaction || "").trim().toUpperCase();
  const productId = (payload.cproditem || "").trim();
  const email = normalizeEmail(payload.ccustemail);

  if (!email) {
    return { status: "ignored", message: "Missing or invalid ccustemail." };
  }

  const plan = planForProduct(productId);
  const user = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      role: true,
      plan: true,
      hostedAiUntil: true,
    },
  });

  switch (action) {
    case "SALE": {
      if (!plan) {
        return {
          status: "ignored",
          message: `Unknown product "${productId}" — check JVZ_PLAN*_ID.`,
        };
      }

      if (user && user.role !== "agency") {
        return {
          status: "ignored",
          message: `Email belongs to a ${user.role} account; not converted.`,
        };
      }

      if (!user) return createAgencyAccount(email, plan, productId, action);

      return upgradeAgencyAccount(
        user.id,
        user.plan,
        user.hostedAiUntil,
        plan,
        productId,
        action,
      );
    }

    case "BILL": {
      if (!plan) {
        return {
          status: "ignored",
          message: `Rebill for unknown product "${productId}".`,
        };
      }
      if (!user) {
        return {
          status: "ignored",
          message: "Rebill for an email with no account (SALE not received?).",
        };
      }
      if (user.role !== "agency") {
        return {
          status: "ignored",
          message: `Rebill email belongs to a ${user.role} account.`,
        };
      }

      return upgradeAgencyAccount(
        user.id,
        user.plan,
        user.hostedAiUntil,
        plan,
        productId,
        action,
      );
    }

    case "CANCEL-REBILL": {
      if (!user) {
        return {
          status: "ignored",
          message: "Cancellation for an unknown email.",
        };
      }
      // plan3 is the only recurring plan; a cancellation disables it.
      const target = plan ?? (user.plan === "plan3" ? "plan3" : null);
      if (target !== "plan3") {
        return {
          status: "ignored",
          message: "Cancellation does not target a recurring plan3 purchase.",
        };
      }
      return revokePlan(
        user.id,
        action,
        "plan3 cancelled — account kept, plan disabled.",
      );
    }

    case "RFND":
    case "CGBK":
    case "INSF": {
      if (!user) {
        return {
          status: "ignored",
          message: `${action} for an email with no account.`,
        };
      }
      return revokePlan(
        user.id,
        action,
        `${action === "RFND" ? "Refund" : action === "CGBK" ? "Chargeback" : "eCheck chargeback"} — plan disabled, data kept.`,
      );
    }

    case "UNCANCEL-REBILL": {
      if (!user || !plan) {
        return { status: "ignored", message: "Nothing to restore." };
      }
      return upgradeAgencyAccount(
        user.id,
        user.plan,
        user.hostedAiUntil,
        plan,
        productId,
        action,
      );
    }

    default:
      return {
        status: "ignored",
        message: `Unhandled ctransaction "${action || "(empty)"}".`,
      };
  }
}

export async function POST(request: Request) {
  let payload: JvzooPayload;
  try {
    payload = await readPayload(request);
  } catch (error) {
    console.warn("[jvzoo] Rejected unreadable payload:", error);
    return json({ error: "Invalid payload" }, 400);
  }

  const ipLimit = rateLimit(`jvzoo:ip:${clientIp(request)}`, 300, 60_000);
  if (!ipLimit.ok) {
    return json({ error: "Too many requests" }, 429);
  }

  const eventKey = jvzooEventKey(payload);
  const secret = process.env.JVZ_SECRET?.trim() || "";
  const verified = secret ? verifyJvzooSignature(payload, secret) : false;

  const baseLog = {
    eventKey,
    ctransaction: (payload.ctransaction || "").trim().toUpperCase(),
    ctransreceipt: (payload.ctransreceipt || "").trim(),
    cproditem: (payload.cproditem || "").trim(),
    ccustemail: normalizeEmail(payload.ccustemail) ?? "",
    raw: payload as Prisma.InputJsonValue,
  };

  // Idempotency: JVZoo retries the identical POST, so an existing row with a
  // final status means this is a duplicate. "received"/"failed" rows are
  // retried (crash recovery / after a config fix).
  const existing = await db.jvzooTxn.findUnique({ where: { eventKey } });
  if (
    existing &&
    existing.status !== "received" &&
    existing.status !== "failed"
  ) {
    // JVZoo retried the same transaction: keep one row, count the calls.
    await db.jvzooTxn.update({
      where: { id: existing.id },
      data: { attempts: { increment: 1 } },
    });

    return json({
      ok: true,
      duplicate: true,
      status: existing.status,
      message: existing.message ?? "Already processed.",
    });
  }

  let txnId: string;
  try {
    if (existing) {
      const updated = await db.jvzooTxn.update({
        where: { id: existing.id },
        data: { status: "received", message: null, verified },
        select: { id: true },
      });
      txnId = updated.id;
    } else {
      const created = await db.jvzooTxn.create({
        data: { ...baseLog, verified, status: "received" },
        select: { id: true },
      });
      txnId = created.id;
    }
  } catch (error) {
    // Unique race: another request logged the same event first.
    if (
      error instanceof PrismaRuntime.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return json({ ok: true, duplicate: true, message: "Already received." });
    }
    throw error;
  }

  if (!secret) {
    const message = "JVZ_SECRET is not configured.";
    await db.jvzooTxn.update({
      where: { id: txnId },
      data: { status: "failed", message },
    });
    console.error(`[jvzoo] ${message}`);
    return json({ error: message }, 500);
  }

  if (!verified) {
    const message = "cverify did not match JVZ_SECRET.";
    await db.jvzooTxn.update({
      where: { id: txnId },
      data: { status: "invalid_signature", message },
    });
    console.warn(`[jvzoo] ${message} (${payload.ctransaction ?? "?"})`);
    return json({ error: "Invalid signature" }, 401);
  }

  try {
    const outcome = await applyEvent(payload);

    await db.jvzooTxn.update({
      where: { id: txnId },
      data: {
        verified: true,
        status: outcome.status,
        message: outcome.message,
        plan: outcome.plan ?? null,
        userId: outcome.userId ?? null,
      },
    });

    return json({
      ok: true,
      status: outcome.status,
      message: outcome.message,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown error";
    console.error("[jvzoo] Failed to process notification:", error);

    await db.jvzooTxn.update({
      where: { id: txnId },
      data: { status: "failed", message: message.slice(0, 500) },
    });

    // Non-200 makes JVZoo retry (hourly for 72h).
    return json({ error: "Processing failed" }, 500);
  }
}
