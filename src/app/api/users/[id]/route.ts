import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { db } from "@/lib/db";
import { deleteBotUploads } from "@/lib/flows/uploads";
import { hashPassword } from "@/lib/password";
import { ADMIN_USER_SELECT, toAdminUserRow } from "@/lib/users";
import { firstIssue, updateUserSchema } from "@/lib/validation";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/**
 * Admin-only: edit email, role, plan and (optionally) password.
 * A password or role change bumps `sessionVersion`, revoking old sessions.
 */
export async function PATCH(request: Request, { params }: Params) {
  const auth = await apiUser("admin");
  if (auth.error) return auth.error;

  const { id } = await params;
  const target = await db.user.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      role: true,
      plan: true,
    },
  });
  if (!target) return jsonError("User not found", 404);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(firstIssue(parsed.error), 400);
  }

  const isSelf = target.id === auth.user.id;
  const role = parsed.data.role;
  const plan = parsed.data.plan ? parsed.data.plan : null;

  if (isSelf && role !== target.role) {
    return jsonError("You cannot change your own role.", 400);
  }
  if (isSelf && parsed.data.password) {
    return jsonError(
      "Use Change password to update your own password.",
      400,
    );
  }

  if (parsed.data.email !== target.email) {
    const taken = await db.user.findUnique({
      where: { email: parsed.data.email },
      select: { id: true },
    });
    if (taken && taken.id !== target.id) {
      return jsonError("That email already has an account.", 409);
    }
  }

  const passwordHash = parsed.data.password
    ? await hashPassword(parsed.data.password)
    : null;
  const roleChanged = role !== target.role;

  try {
    const updated = await db.$transaction(async (tx) => {
      const user = await tx.user.update({
        where: { id: target.id },
        data: {
          email: parsed.data.email,
          role,
          plan,
          planSource: plan
            ? plan !== target.plan
              ? "admin"
              : undefined
            : null,
          ...(passwordHash ? { passwordHash } : {}),
          ...(passwordHash || roleChanged
            ? { sessionVersion: { increment: 1 } }
            : {}),
        },
        select: ADMIN_USER_SELECT,
      });

      // Old reset links must not work after an admin sets a new password.
      if (passwordHash) {
        await tx.passwordResetToken.deleteMany({ where: { userId: target.id } });
      }

      return user;
    });

    return NextResponse.json({ ok: true, user: toAdminUserRow(updated) });
  } catch (error) {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return jsonError("That email already has an account.", 409);
    }
    throw error;
  }
}

/** Admin-only: delete an account. Cascades are defined in the schema. */
export async function DELETE(_request: Request, { params }: Params) {
  const auth = await apiUser("admin");
  if (auth.error) return auth.error;

  const { id } = await params;
  const target = await db.user.findUnique({
    where: { id },
    select: { id: true, email: true },
  });
  if (!target) return jsonError("User not found", 404);

  if (target.id === auth.user.id) {
    return jsonError("You cannot delete your own account.", 400);
  }

  const bots = await db.bot.findMany({
    where: { agencyId: target.id },
    select: { id: true },
  });

  await db.user.delete({ where: { id: target.id } });

  await Promise.allSettled(bots.map((bot) => deleteBotUploads(bot.id)));

  return NextResponse.json({ ok: true, deleted: target.email });
}
