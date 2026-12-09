import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { db } from "@/lib/db";
import { hashPassword, verifyPassword } from "@/lib/password";
import { rateLimit } from "@/lib/request";
import {
  SESSION_COOKIE,
  createSessionToken,
  sessionCookieOptions,
} from "@/lib/session-token";
import { changePasswordSchema, firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

/**
 * Changes the signed-in user's password (used by business logins) and keeps
 * the current session signed in: every other session is revoked.
 */
export async function POST(request: Request) {
  const auth = await apiUser();
  if (auth.error) return auth.error;
  const session = auth.user;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(firstIssue(parsed.error), 400);
  }

  const limit = rateLimit(`password:user:${session.id}`, 10, 15 * 60_000);
  if (!limit.ok) {
    return jsonError("Too many attempts. Please try again later.", 429);
  }

  const account = await db.user.findUnique({
    where: { id: session.id },
    select: { passwordHash: true },
  });
  if (!account) return jsonError("Not signed in", 401);

  const currentOk = await verifyPassword(
    parsed.data.currentPassword,
    account.passwordHash,
  );
  if (!currentOk) {
    return jsonError("Current password is incorrect.", 400);
  }

  const passwordHash = await hashPassword(parsed.data.newPassword);

  const user = await db.$transaction(async (tx) => {
    const updated = await tx.user.update({
      where: { id: session.id },
      data: {
        passwordHash,
        // Revokes every other session for this user.
        sessionVersion: { increment: 1 },
      },
      select: {
        id: true,
        email: true,
        role: true,
        plan: true,
        sessionVersion: true,
      },
    });

    // Old reset links must not work after a password change.
    await tx.passwordResetToken.deleteMany({ where: { userId: session.id } });

    return updated;
  });

  // Issue a fresh cookie for this session so the user is not signed out.
  const token = await createSessionToken({
    userId: user.id,
    email: user.email,
    role: user.role,
    plan: user.plan,
    ver: user.sessionVersion,
  });

  const response = NextResponse.json({
    ok: true,
    message: "Password updated.",
  });
  response.cookies.set(SESSION_COOKIE, token, sessionCookieOptions());
  return response;
}
