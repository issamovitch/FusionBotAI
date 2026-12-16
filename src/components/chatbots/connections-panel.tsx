"use client";

import { useEffect, useState } from "react";

import {
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { IconCheck, IconWarning } from "@/components/ui/icons";

type StripeState = {
  connected: boolean;
  masked: string | null;
  webhookConnected: boolean;
  appUrlIsHttps: boolean;
};

export function ConnectionsPanel({ botId }: { botId: string }) {
  const [loading, setLoading] = useState(true);
  const [stripe, setStripe] = useState<StripeState>({
    connected: false,
    masked: null,
    webhookConnected: false,
    appUrlIsHttps: true,
  });
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/chatbots/${botId}/connections`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          stripe?: StripeState;
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          throw new Error(data.error || "Could not load connections.");
        }
        if (data.stripe) setStripe(data.stripe);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load connections.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId]);

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = key.trim();
    if (!value || saving) return;

    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stripeSecretKey: value }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        stripe?: StripeState;
        error?: string;
      };
      if (!response.ok || !data.stripe) {
        throw new Error(data.error || "Could not save the Stripe key.");
      }
      setStripe(data.stripe);
      setKey("");
      setSaved(true);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save the Stripe key.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function disconnect() {
    if (saving || !stripe.connected) return;
    if (!window.confirm("Disconnect this Stripe account from the chatbot?")) {
      return;
    }
    setSaving(true);
    setError(null);
    setSaved(false);
    try {
      const response = await fetch(`/api/chatbots/${botId}/connections`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ stripeSecretKey: null }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        stripe?: StripeState;
        error?: string;
      };
      if (!response.ok || !data.stripe) {
        throw new Error(data.error || "Could not disconnect Stripe.");
      }
      setStripe(data.stripe);
      setKey("");
    } catch (disconnectError) {
      setError(
        disconnectError instanceof Error
          ? disconnectError.message
          : "Could not disconnect Stripe.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-2">
            <span
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-[#635BFF] text-[15px] font-black leading-none text-white shadow-sm"
              aria-hidden="true"
            >
              S
            </span>
            <h3 className="text-sm font-semibold text-zinc-900">Stripe</h3>
          </span>
          {stripe.connected ? (
            <>
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                <IconCheck /> Connected {stripe.masked}
              </span>
              {stripe.webhookConnected ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-700">
                  <IconCheck /> Webhook connected
                </span>
              ) : (
                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-700">
                  Webhook not connected
                </span>
              )}
            </>
          ) : (
            <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-zinc-500">
              Not connected
            </span>
          )}
        </div>

        <p className="mt-1 text-xs leading-5 text-zinc-500">
          Each chatbot uses its own Stripe secret key for the Stripe checkout
          node. The key is validated with Stripe, stored encrypted, and only
          the last four characters are ever shown. Payment confirmation
          webhooks are created automatically on this Stripe account and their
          signing secret is stored encrypted too.
        </p>

        {!loading && !stripe.appUrlIsHttps ? (
          <p className="mt-4 flex items-start gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
            <IconWarning />
            <span>
              Webhooks need a public https URL. Set <code>APP_URL</code> to
              your https ngrok or production address, then save the Stripe key
              again to connect the webhook.
            </span>
          </p>
        ) : null}

        {loading ? (
          <p className="mt-4 text-xs text-zinc-500">Loading connections…</p>
        ) : (
          <form onSubmit={save} className="mt-4 space-y-3">
            <label className="block">
              <span className={labelClass}>
                {stripe.connected ? "Replace secret key" : "Secret key"}
              </span>
              <input
                type="password"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                autoComplete="off"
                placeholder="sk_live_… or sk_test_…"
                className={inputClass}
                disabled={saving}
              />
            </label>

            {error ? (
              <p
                role="alert"
                className="flex items-start gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                <IconWarning />
                {error}
              </p>
            ) : null}
            {saved ? (
              <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">
                Stripe key validated and saved.
                {stripe.webhookConnected
                  ? " Webhook connected."
                  : stripe.appUrlIsHttps
                    ? ""
                    : " Webhook was not created because APP_URL is not https."}
              </p>
            ) : null}

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={saving || !key.trim()}
              >
                {saving ? "Validating…" : "Save & validate key"}
              </button>
              {stripe.connected ? (
                <button
                  type="button"
                  className={smallButtonClass}
                  onClick={() => void disconnect()}
                  disabled={saving}
                >
                  Disconnect
                </button>
              ) : null}
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
