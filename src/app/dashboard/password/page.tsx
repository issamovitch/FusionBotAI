import type { Metadata } from "next";

import { ChangePasswordForm } from "@/components/auth/change-password-form";
import { requireUser } from "@/lib/auth-guard";

export const metadata: Metadata = { title: "Change password" };

export default async function PasswordPage() {
  const user = await requireUser();

  return (
    <div className="fb-fade-up mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
          Change password
        </h1>
        <p className="mt-1.5 text-sm text-zinc-600">
          Signed in as{" "}
          <span className="font-medium text-zinc-900">{user.email}</span>.
        </p>
      </div>

      <ChangePasswordForm />
    </div>
  );
}
