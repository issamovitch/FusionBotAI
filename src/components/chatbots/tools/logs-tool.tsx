"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import {
  deleteButtonClass,
  inputClass,
  labelClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { IconRefresh } from "@/components/ui/icons";
import { LOG_TYPES, logTypeLabel } from "@/lib/log-types";
import { toastSuccess } from "@/lib/toast";

type BotLogRow = {
  id: string;
  level: string;
  type: string;
  message: string;
  flowId: string | null;
  flowName: string | null;
  nodeKey: string | null;
  nodeLabel: string | null;
  contactId: string | null;
  createdAt: string;
};

type LogsResult = {
  /** Query/reload key this result belongs to. */
  key: string;
  logs: BotLogRow[];
  error: string | null;
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

function levelLabel(level: string): string {
  return level === "warning" ? "Warning" : "Error";
}

export function LogsTool({ botId }: { botId: string }) {
  const [result, setResult] = useState<LogsResult | null>(null);
  const [typeFilter, setTypeFilter] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [clearing, setClearing] = useState(false);

  const hasFilters = Boolean(typeFilter || fromDate || toDate);

  const params = new URLSearchParams();
  if (typeFilter) params.set("type", typeFilter);
  if (fromDate) params.set("from", fromDate);
  if (toDate) params.set("to", toDate);
  const query = params.toString();
  const requestKey = `${query}#${reloadToken}`;

  const loading = result?.key !== requestKey;
  const error = result?.key === requestKey ? result.error : null;
  const logs = loading ? [] : (result?.logs ?? []);

  useEffect(() => {
    const controller = new AbortController();
    const url = `/api/chatbots/${botId}/tools/logs${
      query ? `?${query}` : ""
    }`;

    fetch(url, { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          logs?: BotLogRow[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(data.error || "Could not load logs.");
        }
        return data.logs ?? [];
      })
      .then((rows) => {
        if (controller.signal.aborted) return;
        setResult({ key: requestKey, logs: rows, error: null });
      })
      .catch((loadError: unknown) => {
        if (controller.signal.aborted) return;
        if (
          loadError instanceof DOMException &&
          loadError.name === "AbortError"
        ) {
          return;
        }
        setResult({
          key: requestKey,
          logs: [],
          error:
            loadError instanceof Error
              ? loadError.message
              : "Could not load logs.",
        });
      });

    return () => controller.abort();
  }, [botId, query, requestKey]);

  async function clearLogs() {
    if (clearing) return;
    if (
      !window.confirm(
        "Clear all logs for this chatbot? This permanently deletes every entry and cannot be undone.",
      )
    ) {
      return;
    }
    setClearing(true);
    try {
      const response = await fetch(`/api/chatbots/${botId}/tools/logs`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not clear the logs.");
      }
      setResult({ key: requestKey, logs: [], error: null });
      toastSuccess("Logs cleared.");
    } catch (clearError) {
      setResult({
        key: requestKey,
        logs: [],
        error:
          clearError instanceof Error
            ? clearError.message
            : "Could not clear the logs.",
      });
    } finally {
      setClearing(false);
    }
  }

  function resetFilters() {
    setTypeFilter("");
    setFromDate("");
    setToDate("");
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 rounded-xl border border-zinc-200 bg-zinc-50/60 p-3 sm:grid-cols-2 lg:grid-cols-5 lg:items-end">
        <div>
          <label htmlFor="logs-type" className={labelClass}>
            Type
          </label>
          <select
            id="logs-type"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value)}
            className={inputClass}
          >
            <option value="">All types</option>
            {LOG_TYPES.map((entry) => (
              <option
                key={entry.value}
                value={entry.value}
                title={entry.description}
              >
                {entry.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="logs-from" className={labelClass}>
            From
          </label>
          <input
            id="logs-from"
            type="date"
            value={fromDate}
            onChange={(event) => setFromDate(event.target.value)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="logs-to" className={labelClass}>
            To
          </label>
          <input
            id="logs-to"
            type="date"
            value={toDate}
            onChange={(event) => setToDate(event.target.value)}
            className={inputClass}
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5 lg:col-span-2 lg:justify-end">
          <button
            type="button"
            onClick={resetFilters}
            disabled={!hasFilters}
            className={smallButtonClass}
          >
            Reset filters
          </button>
          <button
            type="button"
            onClick={() => setReloadToken((value) => value + 1)}
            disabled={loading}
            className={smallButtonClass}
          >
            <IconRefresh />
            {loading ? "Refreshing…" : "Refresh"}
          </button>
          <button
            type="button"
            onClick={() => void clearLogs()}
            disabled={clearing || loading}
            className={deleteButtonClass}
          >
            {clearing ? "Clearing…" : "Clear logs"}
          </button>
        </div>
      </div>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-zinc-800">
          Errors and warnings
        </h3>
        {!loading && !error ? (
          <span className="text-xs text-zinc-400">
            {logs.length} entr{logs.length === 1 ? "y" : "ies"}
            {logs.length === 200 ? " (latest 200 shown)" : ""}
          </span>
        ) : null}
      </div>

      {loading ? (
        <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500">
          Loading logs…
        </p>
      ) : logs.length === 0 ? (
        <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500">
          {error
            ? "Logs could not be loaded."
            : hasFilters
              ? "No errors or warnings match these filters."
              : "No errors or warnings in the last 30 days."}
        </p>
      ) : (
        <ul className="space-y-2">
          {logs.map((log) => (
            <li
              key={log.id}
              className="rounded-xl border border-zinc-200 bg-white p-3.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${
                    log.level === "warning"
                      ? "bg-amber-50 text-amber-700 ring-1 ring-amber-200"
                      : "bg-red-50 text-red-700 ring-1 ring-red-200"
                  }`}
                >
                  {levelLabel(log.level)}
                </span>
                <span className="inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 ring-1 ring-zinc-200">
                  {logTypeLabel(log.type)}
                </span>
                <span className="text-[11px] text-zinc-400">
                  {formatDateTime(log.createdAt)}
                </span>
              </div>

              <p className="mt-2 whitespace-pre-wrap break-words text-sm leading-relaxed text-zinc-800">
                {log.message}
              </p>

              {log.flowId || log.contactId || log.nodeLabel ? (
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                  {log.flowId ? (
                    <Link
                      href={`/dashboard/chatbots/${botId}/flows/${log.flowId}`}
                      className="font-medium text-brand-600 no-underline hover:underline"
                    >
                      {log.flowName || "Open flow"}
                    </Link>
                  ) : null}
                  {log.nodeLabel ? (
                    <span className="text-zinc-500">
                      Node: {log.nodeLabel}
                    </span>
                  ) : null}
                  {log.contactId ? (
                    <Link
                      href={`/dashboard/chatbots/${botId}/contacts/${log.contactId}`}
                      className="font-medium text-brand-600 no-underline hover:underline"
                    >
                      Open conversation
                    </Link>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}

      <p className="text-xs leading-relaxed text-zinc-500">
        Logs are kept for 30 days; older entries are removed automatically.
        Secrets and API keys are never shown.
      </p>
    </div>
  );
}
