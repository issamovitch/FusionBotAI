"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import {
  IconClock,
  IconRefresh,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import {
  inputClass,
  smallButtonClass,
} from "@/components/workflows/ui";
import { contactDisplayName } from "@/lib/contacts";
import type {
  RunDetail,
  RunListRow,
  RunLogEntry,
  RunContact,
} from "@/lib/workflows/diagnostics";
import type { WorkflowSummary } from "@/lib/workflows/builder";
import type { WorkflowRunStatus } from "@/lib/workflows/types";

const STATUS_META: Record<
  WorkflowRunStatus,
  { label: string; className: string }
> = {
  running: { label: "Running", className: "bg-sky-100 text-sky-700 ring-sky-200" },
  waiting: {
    label: "Waiting",
    className: "bg-amber-100 text-amber-700 ring-amber-200",
  },
  completed: {
    label: "Completed",
    className: "bg-emerald-100 text-emerald-700 ring-emerald-200",
  },
  failed: { label: "Failed", className: "bg-red-100 text-red-700 ring-red-200" },
  cancelled: {
    label: "Cancelled",
    className: "bg-zinc-200 text-zinc-700 ring-zinc-300",
  },
};

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(value));
}

function formatDuration(ms: number | null): string {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes} min ${Math.round(seconds % 60)} s`;
}

function StatusPill({ status }: { status: WorkflowRunStatus }) {
  const meta = STATUS_META[status];
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ${meta.className}`}
    >
      {meta.label}
    </span>
  );
}

function contactName(contact: RunContact): string {
  return contactDisplayName({
    firstName: contact.firstName,
    lastName: contact.lastName,
    visitorId: contact.visitorId,
  });
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

/** Runs matching the current filters, newest first. */
async function fetchRuns(
  botId: string,
  filters: { workflowId: string; status: string; from: string; to: string },
): Promise<RunListRow[]> {
  const params = new URLSearchParams();
  if (filters.workflowId) params.set("workflowId", filters.workflowId);
  if (filters.status) params.set("status", filters.status);
  if (filters.from) params.set("from", filters.from);
  if (filters.to) params.set("to", filters.to);

  const response = await fetch(
    `/api/chatbots/${botId}/runs${params.size > 0 ? `?${params}` : ""}`,
    { cache: "no-store" },
  );
  const data = (await response.json().catch(() => ({}))) as {
    runs?: RunListRow[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || "Could not load the run logs.");
  }
  return data.runs ?? [];
}

function summarizeRouting(entry: RunLogEntry): string {
  const output = asRecord(entry.output);
  const trigger = typeof output.trigger === "string" ? output.trigger : "route";

  if (output.cancelled) {
    const reason = typeof output.reason === "string" ? output.reason : "";
    return `Run cancelled${reason ? ` · ${reason}` : ""}`;
  }

  const pieces = [`Trigger: ${trigger}`];
  if (typeof output.workflow === "string") pieces.push(output.workflow);
  if (typeof output.keyword === "string") pieces.push(`keyword “${output.keyword}”`);
  if (typeof output.reason === "string") pieces.push(output.reason);
  return pieces.join(" · ");
}

function LogEntry({ entry }: { entry: RunLogEntry }) {
  if (entry.stepKey === "routing") {
    return (
      <li className="rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2">
        <p className="text-[11px] font-semibold text-brand-800">
          Routing decision
        </p>
        <p className="mt-0.5 text-[11px] leading-4 text-brand-900">
          {summarizeRouting(entry)}
        </p>
        {entry.error ? (
          <p className="mt-1 text-[11px] text-red-600">{entry.error}</p>
        ) : null}
      </li>
    );
  }

  return (
    <li className="rounded-lg border border-zinc-200 bg-white px-3 py-2">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-[11px] font-semibold text-zinc-800">
          {entry.stepKey === "required_fields"
            ? "Required fields"
            : entry.stepKey ?? "step"}
        </span>
        {entry.stepType ? (
          <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-zinc-500">
            {entry.stepType}
          </span>
        ) : null}
        <span className="ml-auto text-[10px] text-zinc-400">
          {new Intl.DateTimeFormat("en", {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
          }).format(new Date(entry.createdAt))}
        </span>
      </div>

      {entry.error ? (
        <p className="mt-1 text-[11px] leading-4 text-red-600">{entry.error}</p>
      ) : null}

      {entry.input !== null && entry.input !== undefined ? (
        <details className="mt-1">
          <summary className="cursor-pointer select-none text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            Input
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto rounded bg-zinc-50 px-2 py-1 text-[10px] leading-4 text-zinc-700">
            {JSON.stringify(entry.input, null, 2)}
          </pre>
        </details>
      ) : null}

      {entry.output !== null && entry.output !== undefined ? (
        <details className="mt-1">
          <summary className="cursor-pointer select-none text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
            Output
          </summary>
          <pre className="mt-1 max-h-48 overflow-auto rounded bg-zinc-50 px-2 py-1 text-[10px] leading-4 text-zinc-700">
            {JSON.stringify(entry.output, null, 2)}
          </pre>
        </details>
      ) : null}
    </li>
  );
}

function RunTimeline({
  botId,
  detail,
  onClose,
}: {
  botId: string;
  detail: RunDetail;
  onClose: () => void;
}) {
  const { run, logs } = detail;

  return (
    <Modal onClose={onClose} labelledBy="run-timeline-title" widthClass="max-w-2xl">
      <div className="flex max-h-[80vh] flex-col">
        <div className="border-b border-zinc-200 px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <h2
              id="run-timeline-title"
              className="text-sm font-semibold text-zinc-900"
            >
              {run.workflowName}
            </h2>
            <StatusPill status={run.status} />
          </div>

          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
            <span>
              Contact:{" "}
              <Link
                href={`/dashboard/chatbots/${botId}/contacts/${run.contact.id}`}
                className="font-semibold text-brand-700 no-underline hover:underline"
              >
                {contactName(run.contact)}
              </Link>
            </span>
            <span className="inline-flex items-center gap-1">
              <IconClock />
              {formatDateTime(run.startedAt)}
            </span>
            <span>Duration: {formatDuration(run.durationMs)}</span>
            {run.endReason ? <span>End: {run.endReason}</span> : null}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto bg-zinc-50/60 px-5 py-4">
          {logs.length === 0 ? (
            <p className="py-8 text-center text-xs text-zinc-500">
              This run has no step logs.
            </p>
          ) : (
            <ol className="space-y-2">
              {logs.map((entry) => (
                <LogEntry key={entry.id} entry={entry} />
              ))}
            </ol>
          )}
        </div>

        <div className="flex justify-end border-t border-zinc-200 px-5 py-3">
          <button type="button" className={smallButtonClass} onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

/** Run logs of one chatbot with filters and a step-by-step timeline. */
export function RunLogs({
  botId,
  workflows,
  initialRunId = null,
}: {
  botId: string;
  workflows: WorkflowSummary[];
  initialRunId?: string | null;
}) {
  const [runs, setRuns] = useState<RunListRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [workflowId, setWorkflowId] = useState("");
  const [status, setStatus] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");

  const [detail, setDetail] = useState<RunDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  useEffect(() => {
    let cancelled = false;

    fetchRuns(botId, { workflowId, status, from, to })
      .then((rows) => {
        if (!cancelled) {
          setRuns(rows);
          setError(null);
        }
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load the run logs.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [botId, workflowId, status, from, to, reloadToken]);

  function refresh() {
    setLoading(true);
    setError(null);
    setReloadToken((value) => value + 1);
  }

  const openRun = useCallback(
    async (runId: string) => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const response = await fetch(
          `/api/chatbots/${botId}/runs/${runId}`,
          { cache: "no-store" },
        );
        const data = (await response.json().catch(() => ({}))) as {
          run?: RunDetail["run"];
          logs?: RunLogEntry[];
          error?: string;
        };
        if (!response.ok || !data.run) {
          throw new Error(data.error || "Could not load this run.");
        }
        setDetail({ run: data.run, logs: data.logs ?? [] });
      } catch (loadError) {
        setDetailError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load this run.",
        );
      } finally {
        setDetailLoading(false);
      }
    },
    [botId],
  );

  const openedInitial = useRef(false);
  useEffect(() => {
    if (!initialRunId || openedInitial.current) return;
    openedInitial.current = true;
    void openRun(initialRunId);
  }, [initialRunId, openRun]);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            Workflow
          </span>
          <select
            value={workflowId}
            onChange={(event) => setWorkflowId(event.target.value)}
            className={`${inputClass} min-w-[170px]`}
          >
            <option value="">All workflows</option>
            {workflows.map((workflow) => (
              <option key={workflow.id} value={workflow.id}>
                {workflow.name}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            Status
          </span>
          <select
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className={`${inputClass} min-w-[140px]`}
          >
            <option value="">Any status</option>
            {(Object.keys(STATUS_META) as WorkflowRunStatus[]).map((entry) => (
              <option key={entry} value={entry}>
                {STATUS_META[entry].label}
              </option>
            ))}
          </select>
        </label>

        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            From
          </span>
          <input
            type="date"
            value={from}
            onChange={(event) => setFrom(event.target.value)}
            className={`${inputClass} w-[150px]`}
          />
        </label>

        <label className="block">
          <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wide text-zinc-500">
            To
          </span>
          <input
            type="date"
            value={to}
            onChange={(event) => setTo(event.target.value)}
            className={`${inputClass} w-[150px]`}
          />
        </label>

        <button
          type="button"
          className={smallButtonClass}
          onClick={refresh}
          disabled={loading}
        >
          <IconRefresh />
          Refresh
        </button>

        <p className="ml-auto text-[11px] text-zinc-500">
          Old runs are cleaned up automatically · test chats excluded
        </p>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      {detailError ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {detailError}
        </p>
      ) : null}

      {loading ? (
        <p className="rounded-xl border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          Loading runs…
        </p>
      ) : runs.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-zinc-800">No runs yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-zinc-500">
            Every visitor that enters a workflow shows up here with its routing
            decision and each step it ran.
          </p>
        </div>
      ) : (
        <ul className="space-y-1.5">
          {runs.map((run) => (
            <li key={run.id}>
              <button
                type="button"
                onClick={() => void openRun(run.id)}
                className="flex w-full flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-left shadow-sm transition hover:border-brand-200"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-zinc-900">
                    {run.workflowName}
                  </p>
                  <p className="truncate text-[11px] text-zinc-500">
                    {contactName(run.contact)} · {formatDateTime(run.startedAt)}
                  </p>
                </div>

                <span className="text-[11px] text-zinc-500">
                  {formatDuration(run.durationMs)}
                </span>
                <StatusPill status={run.status} />
              </button>
            </li>
          ))}
        </ul>
      )}

      {detail ? (
        <RunTimeline
          botId={botId}
          detail={detail}
          onClose={() => setDetail(null)}
        />
      ) : null}

      {detailLoading ? (
        <div className="fixed bottom-4 left-1/2 z-50 inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-zinc-900 px-3 py-1.5 text-[11px] font-semibold text-white shadow-lg">
          <IconClock />
          Loading the run timeline…
        </div>
      ) : null}
    </div>
  );
}
