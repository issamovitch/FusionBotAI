import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";

import { requireUser } from "@/lib/auth-guard";
import { db } from "@/lib/db";
import { planLabel } from "@/lib/plans";
import { ROLE_BADGES, ROLE_LABELS } from "@/lib/roles";

export const metadata: Metadata = { title: "Dashboard" };

function formatDate(date: Date | null | undefined) {
  if (!date) return "—";
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(date);
}

const AUTH_CHECKS = [
  "Signed in with a signed JWT stored in an httpOnly cookie",
  "Role and account are re-read from the database on every request",
  "Reset links are single-use, hashed at rest, and expire after 1 hour",
  "Changing a password revokes every existing session",
];

export default async function DashboardPage() {
  const user = await requireUser();

  const account = await db.user.findUnique({
    where: { id: user.id },
    select: {
      createdAt: true,
      lastLoginAt: true,
      planSource: true,
      hostedAiUntil: true,
    },
  });

  if (!account) redirect("/login");

  const hostedAi =
    account.hostedAiUntil && account.hostedAiUntil > new Date()
      ? `Hosted until ${formatDate(account.hostedAiUntil)}`
      : "Not active";

  const stats = [
    {
      label: "Role",
      value: ROLE_LABELS[user.role],
      hint:
        user.role === "admin"
          ? "Full platform access"
          : "Manages bots and client sites",
    },
    {
      label: "Plan",
      value: planLabel(user.plan),
      hint: account.planSource
        ? `Source: ${account.planSource}`
        : "Assigned by JVZoo IPN (feature 2)",
    },
    {
      label: "Hosted AI",
      value: hostedAi,
      hint: user.plan
        ? "Replies are bundled with your plan"
        : "No plan attached yet",
    },
    {
      label: "Session",
      value: "JWT · 7 days",
      hint: "httpOnly · SameSite=Lax",
    },
  ];

  return (
    <div className="fb-fade-up space-y-8">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
            Welcome back
          </h1>
          <p className="mt-1.5 text-sm text-zinc-600">
            Signed in as{" "}
            <span className="font-medium text-zinc-900">{user.email}</span>
          </p>
        </div>
        <span className="inline-flex w-fit items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700">
          <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
          Auth is live
        </span>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <div
            key={stat.label}
            className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm"
          >
            <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">
              {stat.label}
            </p>
            <p className="mt-2 truncate text-lg font-semibold text-zinc-900">
              {stat.value}
            </p>
            <p className="mt-1 text-xs text-zinc-500">{stat.hint}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-6 lg:grid-cols-5">
        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm lg:col-span-3">
          <h2 className="text-base font-semibold text-zinc-900">
            Account details
          </h2>
          <dl className="mt-5 grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Email
              </dt>
              <dd className="mt-1 truncate text-sm font-medium text-zinc-900">
                {user.email}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Role
              </dt>
              <dd className="mt-1">
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${ROLE_BADGES[user.role]}`}
                >
                  {ROLE_LABELS[user.role]}
                </span>
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Member since
              </dt>
              <dd className="mt-1 text-sm text-zinc-800">
                {formatDate(account.createdAt)}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-medium uppercase tracking-wide text-zinc-500">
                Last sign-in
              </dt>
              <dd className="mt-1 text-sm text-zinc-800">
                {formatDate(account.lastLoginAt)}
              </dd>
            </div>
          </dl>

          <div className="mt-6 rounded-xl bg-zinc-50 p-4 text-sm text-zinc-600 ring-1 ring-zinc-200">
            <p className="font-medium text-zinc-800">Testing the guards</p>
            <ul className="mt-2 space-y-1.5">
              <li>
                <a
                  href="/api/auth/me"
                  className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
                >
                  GET /api/auth/me
                </a>{" "}
                — returns your session as JSON.
              </li>
              <li>
                <Link
                  href="/dashboard/users"
                  className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
                >
                  /dashboard/users
                </Link>{" "}
                —{" "}
                {user.role === "admin"
                  ? "you can manage accounts because you are an admin."
                  : "redirects you away; admin role required."}
              </li>
              <li>
                Open{" "}
                <Link
                  href="/dashboard"
                  className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700"
                >
                  /dashboard
                </Link>{" "}
                in a private window to see the login redirect.
              </li>
            </ul>
          </div>
        </section>

        <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm lg:col-span-2">
          <h2 className="text-base font-semibold text-zinc-900">
            Security status
          </h2>
          <ul className="mt-5 space-y-4">
            {AUTH_CHECKS.map((check) => (
              <li key={check} className="flex gap-3">
                <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                  <svg
                    width="12"
                    height="12"
                    viewBox="0 0 24 24"
                    fill="none"
                    aria-hidden="true"
                  >
                    <path
                      d="m5 12.5 4.2 4.2L19 7"
                      stroke="currentColor"
                      strokeWidth="2.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
                <span className="text-sm leading-relaxed text-zinc-600">
                  {check}
                </span>
              </li>
            ))}
          </ul>

          <div className="mt-6 rounded-xl border border-dashed border-brand-200 bg-brand-50/60 p-4">
            <p className="text-xs font-semibold uppercase tracking-wide text-brand-700">
              Next feature
            </p>
            <p className="mt-1 text-sm text-brand-900">
              Chat API — answer visitor questions from the trained site content.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
