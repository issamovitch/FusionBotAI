import { NextResponse } from "next/server";

import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { higherPlan, hostedAiUntilFor } from "@/lib/plans";
import { clientIp, rateLimit } from "@/lib/request";
import {
  SESSION_COOKIE,
  createSessionToken,
  sessionCookieOptions,
} from "@/lib/session-token";
import { firstIssue, registerSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Public sign-up for a JVZoo buyer.
 *
 * A SALE notification only stores the buyer email + plan (no password email is
 * sent). The buyer then registers here with the same email; registration is
 * allowed only when a verified, processed SALE exists for it.
 */
export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request" }, { status: 400 });
  }

  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: firstIssue(parsed.error) },
      { status: 400 },
    );
  }

  const ipLimit = rateLimit(`register:ip:${clientIp(request)}`, 10, 15 * 60_000);
  if (!ipLimit.ok) {
    return NextResponse.json(
      { error: "Too many attempts. Please try again later." },
      { status: 429 },
    );
  }

  const { email, password } = parsed.data;

  const sale = await db.jvzooTxn.findFirst({
    where: {
      ccustemail: email,
      verified: true,
      ctransaction: "SALE",
      status: "processed",
      plan: { not: null },
    },
    orderBy: { createdAt: "desc" },
    select: { plan: true, cproditem: true },
  });

  if (!sale?.plan) {
    return NextResponse.json(
      {
        error:
          "No paid JVZoo purchase was found for that email. Use the email from your JVZoo receipt.",
      },
      { status: 403 },
    );
  }

  const existing = await db.user.findUnique({
    where: { email },
    select: {
      id: true,
      role: true,
      plan: true,
      planSource: true,
      hostedAiUntil: true,
      lastLoginAt: true,
    },
  });

  if (existing) {
    if (existing.role !== "agency") {
      return NextResponse.json(
        { error: "That email belongs to another kind of account." },
        { status: 409 },
      );
    }
    if (!existing.plan) {
      return NextResponse.json(
        {
          error:
            "That purchase is no longer active. Contact support if you think this is a mistake.",
        },
        { status: 409 },
      );
    }
    if (existing.lastLoginAt) {
      return NextResponse.json(
        { error: "An account already exists for that email. Sign in instead." },
        { status: 409 },
      );
    }
  }

  const passwordHash = await hashPassword(password);
  const plan = higherPlan(existing?.plan ?? null, sale.plan) ?? sale.plan;
  const saleSource = sale.cproditem
    ? `jvzoo:SALE:${sale.cproditem}`
    : "jvzoo:SALE";

  const user = existing
    ? await db.user.update({
        where: { id: existing.id },
        data: {
          passwordHash,
          plan,
          planSource: existing.planSource ?? saleSource,
          hostedAiUntil:
            existing.hostedAiUntil ?? hostedAiUntilFor(plan, null),
          // No sessions can exist yet (never signed in), but keep the rule
          // consistent: a password change revokes older tokens.
          sessionVersion: { increment: 1 },
          lastLoginAt: new Date(),
        },
        select: {
          id: true,
          email: true,
          role: true,
          plan: true,
          sessionVersion: true,
        },
      })
    : await db.user.create({
        data: {
          email,
          passwordHash,
          role: "agency",
          plan,
          planSource: saleSource,
          hostedAiUntil: hostedAiUntilFor(plan, null),
          lastLoginAt: new Date(),
        },
        select: {
          id: true,
          email: true,
          role: true,
          plan: true,
          sessionVersion: true,
        },
      });

  const token = await createSessionToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    plan: user.plan,
    ver: user.sessionVersion,
  });

  const response = NextResponse.json({
    ok: true,
    redirectTo: "/dashboard",
    user: { id: user.id, email: user.email, plan: user.plan },
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return response;
}
