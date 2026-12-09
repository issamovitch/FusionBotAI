import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";

import { db } from "@/lib/db";
import {
  SESSION_COOKIE,
  verifySessionToken,
  type SessionPlan,
  type SessionRole,
} from "@/lib/session-token";

export type AuthUser = {
  id: string;
  email: string;
  role: SessionRole;
  plan: SessionPlan;
  sessionVersion: number;
};

/**
 * Reads and verifies the session cookie, then confirms the user still exists
 * and their session version has not been revoked. Always use this for
 * authorization decisions (the JWT alone can be stale).
 */
export const getSession = cache(async (): Promise<AuthUser | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const claims = await verifySessionToken(token);
  if (!claims) return null;

  const user = await db.user.findUnique({
    where: { id: claims.userId },
    select: {
      id: true,
      email: true,
      role: true,
      plan: true,
      sessionVersion: true,
    },
  });

  if (!user || user.sessionVersion !== claims.ver) return null;

  return user;
});
