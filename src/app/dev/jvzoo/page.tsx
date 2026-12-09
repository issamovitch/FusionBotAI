import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { JvzooSimulator } from "@/components/dev/jvzoo-simulator";
import { jvzooProductConfig } from "@/lib/jvzoo";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "JVZoo IPN simulator" };

export default function JvzooSimulatorPage() {
  // Dev-only. `next build` runs with NODE_ENV=production, so this page is not
  // part of the shipped app.
  if (process.env.NODE_ENV === "production") notFound();

  return (
    <main className="mx-auto w-full max-w-4xl px-5 pt-10 pb-[200px] sm:px-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-zinc-900 sm:text-3xl">
            JVZoo IPN simulator
          </h1>
        </div>
        <Link
          href="/dashboard"
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm font-medium text-zinc-700 transition hover:bg-zinc-50"
        >
          Back to dashboard
        </Link>
      </div>

      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-zinc-600">
        Builds a JVZIPN form post, computes <code>cverify</code> from{" "}
        <code>JVZ_SECRET</code>, and sends it through the real{" "}
        <code>POST /api/jvzoo/ipn</code> handler. Every call is written to{" "}
        <code>JvzooTxn</code>. Disabled in production.
      </p>

      <div className="mt-8">
        <JvzooSimulator
          products={jvzooProductConfig()}
          secretConfigured={Boolean(process.env.JVZ_SECRET?.trim())}
        />
      </div>
    </main>
  );
}
