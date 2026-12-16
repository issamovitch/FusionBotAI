"use client";

import { useState } from "react";

import {
  deleteButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import {
  normalizeAllowedDomains,
  normalizeDomainEntry,
} from "@/lib/allowed-domains";
import { toastSuccess } from "@/lib/toast";

export function AllowedDomainsTool({
  botId,
  initialDomains,
  onSaved,
}: {
  botId: string;
  initialDomains: string[];
  onSaved?: (domains: string[]) => void;
}) {
  const initial = normalizeAllowedDomains(initialDomains);
  const [domains, setDomains] = useState<string[]>(initial);
  const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(initial));
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dirty = JSON.stringify(domains) !== savedSnapshot;

  function addDomain() {
    const value = input.trim();
    if (!value) return;
    const normalized = normalizeDomainEntry(value);
    if (!normalized) {
      setError("Enter a domain like example.com or *.example.com.");
      return;
    }
    setError(null);
    setInput("");
    if (domains.includes(normalized)) return;
    setDomains((current) => [...current, normalized]);
  }

  async function save() {
    if (saving) return;
    setError(null);
    setSaving(true);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/tools/allowed-domains`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ domains }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        domains?: string[];
        error?: string;
      };
      if (!response.ok || !data.domains) {
        throw new Error(data.error || "Could not save allowed domains.");
      }
      const saved = normalizeAllowedDomains(data.domains);
      setDomains(saved);
      setSavedSnapshot(JSON.stringify(saved));
      onSaved?.(saved);
      toastSuccess("Allowed domains saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save allowed domains.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      {domains.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <p className="font-semibold">No domain restrictions are set.</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-800">
            The widget can currently run on any website. We recommend adding
            the domains where you embed this chatbot.
          </p>
        </div>
      ) : (
        <p className="text-xs leading-relaxed text-zinc-500">
          The widget only loads on these sites. Requests from other sites,
          including chat messages, clicks and voice uploads, are blocked by the
          server.
        </p>
      )}

      <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
        <label htmlFor="allowed-domain-input" className={labelClass}>
          Add a domain
        </label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            id="allowed-domain-input"
            value={input}
            onChange={(event) => {
              setInput(event.target.value);
              setError(null);
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                addDomain();
              }
            }}
            placeholder="example.com or *.example.com"
            disabled={saving}
            className={inputClass}
          />
          <button
            type="button"
            onClick={addDomain}
            disabled={saving || !input.trim()}
            className={`${smallButtonClass} shrink-0`}
          >
            Add domain
          </button>
        </div>
        <p className="mt-2 text-[11px] leading-relaxed text-zinc-500">
          <code>example.com</code> matches exactly that domain.{" "}
          <code>*.example.com</code> matches subdomains such as{" "}
          <code>shop.example.com</code>. Localhost and our preview, magic link
          and QR pages are always allowed.
        </p>
      </div>

      {domains.length > 0 ? (
        <div>
          <h3 className="mb-2 text-sm font-semibold text-zinc-800">
            Allowed domains ({domains.length})
          </h3>
          <ul className="flex flex-wrap gap-2">
            {domains.map((domain) => (
              <li
                key={domain}
                className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-white py-1 pl-3 pr-1 text-xs font-medium text-zinc-700 shadow-sm"
              >
                <span className="font-mono">{domain}</span>
                <button
                  type="button"
                  onClick={() => {
                    setDomains((current) =>
                      current.filter((entry) => entry !== domain),
                    );
                    setError(null);
                  }}
                  disabled={saving}
                  aria-label={`Remove ${domain}`}
                  className={deleteButtonClass}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-xs text-zinc-400">
          {dirty ? "Unsaved changes" : "All changes saved"}
        </span>
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving || !dirty}
          className={primaryButtonClass}
        >
          {saving ? "Saving…" : "Save domains"}
        </button>
      </div>
    </div>
  );
}
