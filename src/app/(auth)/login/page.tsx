import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { LoginForm } from "@/components/auth/login-form";
import { getSession } from "@/lib/session";

export const metadata: Metadata = { title: "Sign in" };

function safeNext(value: string | string[] | undefined): string {
  if (typeof value !== "string") return "/dashboard";
  // Only dashboard paths are valid destinations; this also prevents a
  // post-login bounce back to /login.
  if (
    (value !== "/dashboard" &&
      !value.startsWith("/dashboard/") &&
      !value.startsWith("/dashboard?")) ||
    value.startsWith("//") ||
    value.startsWith("/\\")
  ) {
    return "/dashboard";
  }
  return value;
}

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const params = await searchParams;
  const next = safeNext(params.next);

  // DB-verified: a JWT for a revoked session must not keep bouncing the user
  // between /login and /dashboard.
  const session = await getSession();
  if (session) redirect(next);

  return (
    <LoginForm
      next={next}
      showDemoAccounts={process.env.NODE_ENV !== "production"}
    />
  );
}
