import type { Metadata } from "next";

import { UserManager } from "@/components/users/user-manager";
import { requireRole } from "@/lib/auth-guard";
import { db } from "@/lib/db";
import { ADMIN_USER_SELECT, toAdminUserRow } from "@/lib/users";

export const metadata: Metadata = { title: "Users" };

export default async function UsersPage() {
  const admin = await requireRole("admin");

  const users = await db.user.findMany({
    orderBy: { createdAt: "asc" },
    select: ADMIN_USER_SELECT,
  });

  return (
    <div className="fb-fade-up space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
          Users
        </h1>
        <p className="mt-1.5 max-w-2xl text-sm text-zinc-600">
          Create accounts, change roles and plans, reset passwords or remove
          users. Password and role changes sign that user out of other devices.
        </p>
      </div>

      <UserManager
        initialUsers={users.map(toAdminUserRow)}
        currentUserId={admin.id}
      />
    </div>
  );
}
