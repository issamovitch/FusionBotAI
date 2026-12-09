import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";

import { apiUser, jsonError } from "@/lib/auth-guard";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/password";
import { ADMIN_USER_SELECT, toAdminUserRow } from "@/lib/users";
import { createUserSchema, firstIssue } from "@/lib/validation";

export const dynamic = "force-dynamic";

/** Admin-only: every account, with the links the users page shows. */
export async function GET() {
  const auth = await apiUser("admin");
  if (auth.error) return auth.error;

  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: ADMIN_USER_SELECT,
  });

  return NextResponse.json({ users: users.map(toAdminUserRow) });
}

/** Admin-only: create an account. */
export async function POST(request: Request) {
  const auth = await apiUser("admin");
  if (auth.error) return auth.error;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonError("Invalid request", 400);
  }

  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(firstIssue(parsed.error), 400);
  }

  const { email, password, role } = parsed.data;
  const plan = parsed.data.plan ? parsed.data.plan : null;

  const taken = await db.user.findUnique({
    where: { email },
    select: { id: true },
  });
  if (taken) return jsonError("That email already has an account.", 409);

  const passwordHash = await hashPassword(password);

  try {
    const created = await db.user.create({
      data: {
        email,
        passwordHash,
        role,
        plan,
        planSource: plan ? "admin" : null,
      },
      select: ADMIN_USER_SELECT,
    });

    return NextResponse.json(
      { ok: true, user: toAdminUserRow(created) },
      { status: 201 },
    );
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
