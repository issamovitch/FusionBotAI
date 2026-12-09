"use client";

import { useState, type FormEvent } from "react";

import { IconSend } from "@/components/ui/icons";

const ACTIONS = [
  "SALE",
  "BILL",
  "CANCEL-REBILL",
  "RFND",
  "CGBK",
  "UNCANCEL-REBILL",
] as const;

type Plan = "plan1" | "plan2" | "plan3";

type CallResult = {
  httpStatus: number;
  body: unknown;
};

type SimulateResponse = {
  payload?: Record<string, string>;
  first?: CallResult;
  second?: CallResult | null;
  error?: string;
};

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 shadow-sm outline-none transition focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20";

export function JvzooSimulator({
  products,
  secretConfigured,
}: {
  products: Record<Plan, string | null>;
  secretConfigured: boolean;
}) {
  const [action, setAction] = useState<string>("SALE");
  const [plan, setPlan] = useState<Plan>("plan1");
  const [email, setEmail] = useState("jvzoo.buyer@example.com");
  const [name, setName] = useState("Test Buyer");
  const [amount, setAmount] = useState("27.00");
  const [sendTwice, setSendTwice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<SimulateResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const missingProducts = (Object.keys(products) as Plan[]).filter(
    (key) => !products[key],
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setResult(null);

    try {
      const response = await fetch("/api/dev/jvzoo-simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action,
          plan,
          email,
          name,
          amount,
          sendTwice,
        }),
      });
      const data = (await response.json()) as SimulateResponse;
      if (!response.ok) {
        setError(data.error || `Request failed (${response.status})`);
      } else {
        setResult(data);
      }
    } catch (requestError) {
      setError(
        requestError instanceof Error ? requestError.message : "Request failed",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {!secretConfigured && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <strong>JVZ_SECRET is empty.</strong> Add it to <code>.env</code> and
          restart the dev server.
        </p>
      )}

      {missingProducts.length > 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          Missing product ids:{" "}
          <code>
            {missingProducts.map((p) => `JVZ_${p.toUpperCase()}_ID`).join(", ")}
          </code>
          .
        </p>
      )}

      <form
        onSubmit={submit}
        className="grid gap-4 rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm sm:grid-cols-2"
      >
        <label className="space-y-1.5 text-sm font-medium text-zinc-700">
          ctransaction
          <select
            className={inputClass}
            value={action}
            onChange={(event) => setAction(event.target.value)}
          >
            {ACTIONS.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5 text-sm font-medium text-zinc-700">
          Product (cproditem)
          <select
            className={inputClass}
            value={plan}
            onChange={(event) => setPlan(event.target.value as Plan)}
          >
            {(Object.keys(products) as Plan[]).map((key) => (
              <option key={key} value={key}>
                {key} — {products[key] || "not configured"}
              </option>
            ))}
          </select>
        </label>

        <label className="space-y-1.5 text-sm font-medium text-zinc-700">
          ccustemail
          <input
            className={inputClass}
            type="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>

        <label className="space-y-1.5 text-sm font-medium text-zinc-700">
          ccustname
          <input
            className={inputClass}
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>

        <label className="space-y-1.5 text-sm font-medium text-zinc-700">
          ctransamount
          <input
            className={inputClass}
            required
            value={amount}
            onChange={(event) => setAmount(event.target.value)}
          />
        </label>

        <label className="flex items-center gap-2 self-end pb-2 text-sm text-zinc-700">
          <input
            type="checkbox"
            checked={sendTwice}
            onChange={(event) => setSendTwice(event.target.checked)}
            className="h-4 w-4 rounded border-zinc-300 text-brand-600"
          />
          Send twice (idempotency check)
        </label>

        <div className="flex items-center gap-3 sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:opacity-60"
          >
            <IconSend />
            {busy ? "Sending…" : "Send IPN"}
          </button>
          <p className="text-xs text-zinc-500">
            Signs the payload with <code>JVZ_SECRET</code> and calls the real
            endpoint.
          </p>
        </div>
      </form>

      {error && (
        <p className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </p>
      )}

      {result?.first && (
        <div className="space-y-4">
          <CallCard title="JVZoo response" call={result.first} />
          {result.second && (
            <CallCard title="Retry (same payload)" call={result.second} />
          )}
          <details className="rounded-2xl border border-zinc-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-semibold text-zinc-800">
              Signed payload sent
            </summary>
            <pre className="mt-3 overflow-x-auto rounded-lg bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-100">
              {JSON.stringify(result.payload, null, 2)}
            </pre>
          </details>
        </div>
      )}
    </div>
  );
}

function CallCard({ title, call }: { title: string; call: CallResult }) {
  const ok = call.httpStatus >= 200 && call.httpStatus < 300;

  return (
    <div className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-zinc-800">{title}</h3>
        <span
          className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
            ok
              ? "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200"
              : "bg-red-50 text-red-700 ring-1 ring-red-200"
          }`}
        >
          HTTP {call.httpStatus}
        </span>
      </div>
      <pre className="mt-3 overflow-x-auto rounded-lg bg-zinc-950 p-4 text-xs leading-relaxed text-zinc-100">
        {JSON.stringify(call.body, null, 2)}
      </pre>
    </div>
  );
}
