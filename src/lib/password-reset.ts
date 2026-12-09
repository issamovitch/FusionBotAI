import "server-only";

import { createHash, randomBytes } from "node:crypto";

import { db } from "@/lib/db";

export const RESET_TTL_MS = 60 * 60 * 1000; // password reset: 1 hour

export function hashResetToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Creates a single-use token for an existing user, invalidating any previous
 * one. The raw token is only ever returned to the caller (to put in an email);
 * the database stores its SHA-256 hash.
 */
export async function issueResetToken(
  userId: string,
  ttlMs: number = RESET_TTL_MS,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashResetToken(token);
  const expiresAt = new Date(Date.now() + ttlMs);

  await db.$transaction([
    db.passwordResetToken.deleteMany({ where: { userId } }),
    db.passwordResetToken.create({
      data: { userId, tokenHash, expiresAt },
    }),
  ]);

  return token;
}

export function appUrl(): string {
  return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
}

export function resetPasswordUrl(token: string): string {
  return `${appUrl()}/reset-password?token=${encodeURIComponent(token)}`;
}
