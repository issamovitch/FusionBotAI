"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

import {
  IconAlert,
  IconPencil,
  IconPlay,
  IconPlus,
  IconTrash,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import {
  dangerButtonClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { triggerSummary } from "@/lib/flows/display";
import type { FlowSummary } from "@/lib/flows/types";

const FlowBuilder = dynamic(
  () =>
    import("@/components/flows/flow-builder").then(
      (module) => module.FlowBuilder,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-500">
        Loading the flow builder…
      </div>
    ),
  },
);

function relativeTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return "a while ago";
  const minutes = Math.max(0, Math.round((Date.now() - then) / 60_000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

async function fetchFlows(botId: string): Promise<FlowSummary[]> {
  const response = await fetch(`/api/chatbots/${botId}/flows`, {
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as {
    flows?: FlowSummary[];
    error?: string;
  };
  if (!response.ok) {
    throw new Error(data.error || "Could not load the flows.");
  }
  return data.flows ?? [];
}

type DeleteTarget = FlowSummary;

export function FlowsPanel({
  botId,
  onBuilderDirty,
}: {
  botId: string;
  /** Told when the open builder has unsaved edits (tab-switch guard). */
  onBuilderDirty?: (dirty: boolean) => void;
}) {
  const [flows, setFlows] = useState<FlowSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteUsedBy, setDeleteUsedBy] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setFlows(await fetchFlows(botId));
    } catch (loadError) {
      setError(
        loadError instanceof Error
          ? loadError.message
          : "Could not load the flows.",
      );
    } finally {
      setLoading(false);
    }
  }, [botId]);

  useEffect(() => {
    let cancelled = false;

    fetchFlows(botId)
      .then((rows) => {
        if (cancelled) return;
        setFlows(rows);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load the flows.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [botId]);

  async function create() {
    if (creating) return;
    setCreating(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "New flow" }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        flow?: { id: string };
        error?: string;
      };
      if (!response.ok || !data.flow) {
        setError(data.error || "Could not create the flow.");
        return;
      }
      setOpenId(data.flow.id);
    } catch {
      setError("Network error while creating the flow.");
    } finally {
      setCreating(false);
    }
  }

  function openDelete(flow: FlowSummary) {
    setDeleteTarget(flow);
    setDeleteError(null);
    setDeleteUsedBy([]);
  }

  async function remove(force: boolean) {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);

    try {
      const response = await fetch(
        `/api/chatbots/${botId}/flows/${deleteTarget.id}${
          force ? "?force=1" : ""
        }`,
        { method: "DELETE" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        usedBy?: string[];
      };

      if (response.status === 409 && data.usedBy?.length) {
        setDeleteUsedBy(data.usedBy);
        return;
      }
      if (!response.ok) {
        setDeleteError(data.error || "Could not delete the flow.");
        return;
      }

      setDeleteTarget(null);
      await load();
    } catch {
      setDeleteError("Network error while deleting the flow.");
    } finally {
      setDeleting(false);
    }
  }

  if (openId) {
    return (
      <FlowBuilder
        botId={botId}
        flowId={openId}
        onDirtyChange={onBuilderDirty}
        onClose={() => {
          setOpenId(null);
          void load();
        }}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Flows</h2>
          <p className="mt-1 max-w-2xl text-xs leading-5 text-zinc-500">
            Chains of nodes the AI can run from a trigger, a button or another
            flow. Builder changes autosave to a draft; Publish makes the draft
            live.
          </p>
        </div>
        <button
          type="button"
          className={primaryButtonClass}
          onClick={() => void create()}
          disabled={creating}
        >
          <IconPlus />
          {creating ? "Creating…" : "New flow"}
        </button>
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="rounded-xl border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          Loading flows…
        </p>
      ) : flows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-zinc-800">No flows yet</p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-zinc-500">
            Create a flow, add nodes, connect the Start node and give it a
            trigger. Changes are drafted automatically and go live when you
            publish them.
          </p>
          <button
            type="button"
            className={`${primaryButtonClass} mt-3`}
            onClick={() => void create()}
            disabled={creating}
          >
            <IconPlus />
            Create the first flow
          </button>
        </div>
      ) : (
        <ul className="space-y-2">
          {flows.map((flow) => (
            <li
              key={flow.id}
              className="rounded-xl border border-zinc-200 bg-white p-3 shadow-sm transition hover:border-brand-200"
            >
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOpenId(flow.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <IconPlay />
                  </span>
                  <span className="min-w-0">
                    <span className="flex items-center gap-1.5">
                      {flow.hasDraft ? (
                        <span
                          className="h-2 w-2 shrink-0 rounded-full bg-red-500"
                          title="Unpublished changes"
                          aria-label="Unpublished changes"
                        />
                      ) : null}
                      <span className="block truncate text-sm font-semibold text-zinc-900">
                        {flow.name}
                      </span>
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                      <span
                        className="max-w-[320px] truncate rounded-full bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-600"
                        title={triggerSummary(flow)}
                      >
                        {triggerSummary(flow)}
                      </span>
                      <span>
                        {flow.stepCount}{" "}
                        {flow.stepCount === 1 ? "node" : "nodes"}
                      </span>
                      <span>· edited {relativeTime(flow.updatedAt)}</span>
                    </span>
                  </span>
                </button>

                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ${
                    flow.active
                      ? "bg-emerald-100 text-emerald-700 ring-emerald-200"
                      : "bg-zinc-100 text-zinc-500 ring-zinc-200"
                  }`}
                >
                  {flow.active ? "Active" : "Inactive"}
                </span>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => setOpenId(flow.id)}
                  >
                    <IconPencil />
                    Edit
                  </button>
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => openDelete(flow)}
                  >
                    <IconTrash />
                    Delete
                  </button>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}

      {deleteTarget ? (
        <Modal
          onClose={() => setDeleteTarget(null)}
          labelledBy="delete-flow-title"
          widthClass="max-w-md"
        >
          <div className="p-5">
            <h4
              id="delete-flow-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Delete “{deleteTarget.name}”?
            </h4>

            {deleteUsedBy.length > 0 ? (
              <div className="mt-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                <p className="flex items-center gap-1.5 font-semibold">
                  <IconAlert /> This flow is used by another flow or button
                </p>
                <p className="mt-0.5">
                  Used by: {deleteUsedBy.join(", ")}. Deleting it leaves those
                  links broken.
                </p>
              </div>
            ) : (
              <p className="mt-1 text-xs leading-5 text-zinc-600">
                The flow and its nodes are removed. This cannot be undone.
              </p>
            )}

            {deleteError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {deleteError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => setDeleteTarget(null)}
              >
                Cancel
              </button>
              {deleteUsedBy.length > 0 ? (
                <button
                  type="button"
                  className={dangerButtonClass}
                  disabled={deleting}
                  onClick={() => void remove(true)}
                >
                  {deleting ? "Deleting…" : "Delete anyway"}
                </button>
              ) : (
                <button
                  type="button"
                  className={dangerButtonClass}
                  disabled={deleting}
                  onClick={() => void remove(false)}
                >
                  <IconTrash />
                  {deleting ? "Deleting…" : "Delete"}
                </button>
              )}
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
