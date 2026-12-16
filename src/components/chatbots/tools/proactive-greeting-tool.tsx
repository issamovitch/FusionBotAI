"use client";

import { useMemo, useState } from "react";

import {
  deleteButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import {
  DEFAULT_PROACTIVE_GREETING,
  MAX_GREETING_DELAY_SECONDS,
  normalizeProactiveGreeting,
  type ProactiveGreetingConfig,
  type ProactiveUrlRule,
  type ProactiveUrlRuleMatch,
} from "@/lib/proactive-greeting";
import { toastSuccess } from "@/lib/toast";

function newRuleId(): string {
  try {
    if (
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
    ) {
      return crypto.randomUUID();
    }
  } catch {
    /* fall through */
  }
  return `rule-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

export function ProactiveGreetingTool({
  botId,
  initialGreeting,
  onSaved,
}: {
  botId: string;
  initialGreeting: ProactiveGreetingConfig;
  onSaved?: (greeting: ProactiveGreetingConfig) => void;
}) {
  const initial = useMemo(
    () => normalizeProactiveGreeting(initialGreeting),
    [initialGreeting],
  );
  const [config, setConfig] = useState<ProactiveGreetingConfig>(() => ({
    ...initial,
    urlRules: initial.urlRules.map((rule) => ({ ...rule })),
  }));
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initial),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const dirty = JSON.stringify(config) !== savedSnapshot;

  function update(patch: Partial<ProactiveGreetingConfig>) {
    setConfig((current) => ({ ...current, ...patch }));
    setError(null);
  }

  function addRule() {
    if (config.urlRules.length >= 20) return;
    const rule: ProactiveUrlRule = {
      id: newRuleId(),
      match: "contains",
      value: "",
    };
    update({ urlRules: [...config.urlRules, rule] });
  }

  function updateRule(id: string, patch: Partial<ProactiveUrlRule>) {
    update({
      urlRules: config.urlRules.map((rule) =>
        rule.id === id ? { ...rule, ...patch } : rule,
      ),
    });
  }

  function removeRule(id: string) {
    update({ urlRules: config.urlRules.filter((rule) => rule.id !== id) });
  }

  async function save() {
    if (saving) return;
    setError(null);

    const message = config.message.trim();
    if (config.enabled && !message) {
      setError("Write a greeting message before turning it on.");
      return;
    }
    for (let index = 0; index < config.urlRules.length; index += 1) {
      if (!config.urlRules[index].value.trim()) {
        setError(`Enter a URL or path for page rule ${index + 1}, or remove it.`);
        return;
      }
    }

    setSaving(true);
    try {
      const payload = {
        enabled: config.enabled,
        message,
        delaySeconds: config.delaySeconds || DEFAULT_PROACTIVE_GREETING.delaySeconds,
        urlRules: config.urlRules.map((rule) => ({
          id: rule.id,
          match: rule.match,
          value: rule.value.trim(),
        })),
      };
      const response = await fetch(
        `/api/chatbots/${botId}/tools/proactive-greeting`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        proactiveGreeting?: ProactiveGreetingConfig;
        error?: string;
      };
      if (!response.ok || !data.proactiveGreeting) {
        throw new Error(data.error || "Could not save the proactive greeting.");
      }
      const saved = normalizeProactiveGreeting(data.proactiveGreeting);
      setConfig(saved);
      setSavedSnapshot(JSON.stringify(saved));
      onSaved?.(saved);
      toastSuccess("Proactive greeting saved.");
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Could not save the proactive greeting.",
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(event) => update({ enabled: event.target.checked })}
            disabled={saving}
            className="mt-0.5 h-4 w-4 rounded border-zinc-300 text-brand-600"
          />
          <span>
            <span className="block text-sm font-semibold text-zinc-800">
              Show a proactive greeting
            </span>
            <span className="mt-0.5 block text-xs leading-relaxed text-zinc-500">
              A small bubble above the chat launcher. It shows once per visitor
              per day; closing it hides it and clicking it opens the widget.
            </span>
          </span>
        </label>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_180px]">
        <div>
          <label htmlFor="greeting-message" className={labelClass}>
            Greeting message
          </label>
          <textarea
            id="greeting-message"
            value={config.message}
            onChange={(event) =>
              update({ message: event.target.value.slice(0, 500) })
            }
            rows={3}
            maxLength={500}
            disabled={saving}
            placeholder="Need help? Ask us anything!"
            className={`${inputClass} resize-y`}
          />
          <p className="mt-1 text-[11px] text-zinc-500">
            Keep it short. Styled with the chatbot&apos;s theme.
          </p>
        </div>
        <div>
          <label htmlFor="greeting-delay" className={labelClass}>
            Delay (seconds)
          </label>
          <input
            id="greeting-delay"
            type="number"
            min={1}
            max={MAX_GREETING_DELAY_SECONDS}
            value={config.delaySeconds}
            onChange={(event) => {
              const value = Number(event.target.value);
              update({
                delaySeconds: Number.isFinite(value)
                  ? Math.max(1, Math.min(MAX_GREETING_DELAY_SECONDS, Math.round(value)))
                  : DEFAULT_PROACTIVE_GREETING.delaySeconds,
              });
            }}
            disabled={saving}
            className={inputClass}
          />
          <p className="mt-1 text-[11px] text-zinc-500">
            Default 8 seconds.
          </p>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-zinc-200">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-zinc-50/70 px-4 py-2.5">
          <div>
            <h3 className="text-sm font-semibold text-zinc-800">
              Page URL rules (optional)
            </h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Leave empty to show on every page. When rules exist, the greeting
              shows only on pages matching any rule.
            </p>
          </div>
          <button
            type="button"
            onClick={addRule}
            disabled={saving || config.urlRules.length >= 20}
            className={smallButtonClass}
          >
            Add rule
          </button>
        </div>
        {config.urlRules.length === 0 ? (
          <p className="px-4 py-5 text-xs text-zinc-400">
            No page rules — the greeting shows on every page.
          </p>
        ) : (
          <ul className="space-y-2 p-3">
            {config.urlRules.map((rule, index) => (
              <li
                key={rule.id}
                className="flex flex-col gap-2 rounded-lg border border-zinc-200 bg-white p-3 sm:flex-row sm:items-center"
              >
                <select
                  value={rule.match}
                  onChange={(event) =>
                    updateRule(rule.id, {
                      match: event.target.value as ProactiveUrlRuleMatch,
                    })
                  }
                  disabled={saving}
                  aria-label={`Page rule ${index + 1} match type`}
                  className={`${inputClass} sm:w-32`}
                >
                  <option value="contains">Contains</option>
                  <option value="equals">Equals</option>
                </select>
                <input
                  value={rule.value}
                  onChange={(event) =>
                    updateRule(rule.id, {
                      value: event.target.value.slice(0, 500),
                    })
                  }
                  disabled={saving}
                  aria-label={`Page rule ${index + 1} URL or path`}
                  placeholder="/pricing or https://example.com/page"
                  maxLength={500}
                  className={inputClass}
                />
                <button
                  type="button"
                  onClick={() => removeRule(rule.id)}
                  disabled={saving}
                  className={`${deleteButtonClass} shrink-0`}
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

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
          {saving ? "Saving…" : "Save greeting"}
        </button>
      </div>
    </div>
  );
}
