import "server-only";

import { redirect } from "next/navigation";
import { NextResponse } from "next/server";

import { getSession, type AuthUser } from "@/lib/session";
import type { SessionRole } from "@/lib/session-token";

/** Page guard: any signed-in user. */
export async function requireUser(): Promise<AuthUser> {
  const user = await getSession();
  if (!user) redirect("/login");
  return user;
}

/** Page guard: signed-in user with one of the given roles. */
export async function requireRole(
  ...roles: SessionRole[]
): Promise<AuthUser> {
  const user = await requireUser();
  if (!roles.includes(user.role)) redirect("/dashboard");
  return user;
}

type ApiAuthSuccess = { user: AuthUser; error: null };
type ApiAuthFailure = { user: null; error: NextResponse };

/**
 * API guard. Returns an error response when the caller is not signed in (or
 * lacks one of the allowed roles).
 */
export async function apiUser(
  ...roles: SessionRole[]
): Promise<ApiAuthSuccess | ApiAuthFailure> {
  const user = await getSession();
  if (!user) {
    return {
      user: null,
      error: NextResponse.json({ error: "Not signed in" }, { status: 401 }),
    };
  }
  if (roles.length > 0 && !roles.includes(user.role)) {
    return {
      user: null,
      error: NextResponse.json({ error: "Forbidden" }, { status: 403 }),
    };
  }
  return { user, error: null };
}

export function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}
