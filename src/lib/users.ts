import type { Prisma } from "@prisma/client";

/** Shared column set for the admin users page and its API. */
export const ADMIN_USER_SELECT = {
  id: true,
  email: true,
  role: true,
  plan: true,
  planSource: true,
  createdAt: true,
  lastLoginAt: true,
  _count: { select: { bots: true } },
} as const;

type AdminUserRecord = Prisma.UserGetPayload<{
  select: typeof ADMIN_USER_SELECT;
}>;

/** Plain, JSON-safe shape rendered by the users table. */
export type AdminUserRow = {
  id: string;
  email: string;
  role: "admin" | "agency";
  plan: string | null;
  planSource: string | null;
  createdAt: string;
  lastLoginAt: string | null;
  /** Bots owned (agency accounts): deleted with the account. */
  bots: number;
};

export function toAdminUserRow(user: AdminUserRecord): AdminUserRow {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    plan: user.plan,
    planSource: user.planSource,
    createdAt: user.createdAt.toISOString(),
    lastLoginAt: user.lastLoginAt ? user.lastLoginAt.toISOString() : null,
    bots: user._count.bots,
  };
}
