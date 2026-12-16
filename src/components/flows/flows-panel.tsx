"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import {
  IconAlert,
  IconPencil,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconTrash,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import {
  dangerButtonClass,
  deleteButtonClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { triggerSummary } from "@/lib/flows/display";
import type {
  FlowBuilderVariables,
  FlowDetailContext,
  FlowSummary,
} from "@/lib/flows/types";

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
  initialFlows,
  initialBuilder,
}: {
  botId: string;
  /** Told when the open builder has unsaved edits (tab-switch guard). */
  onBuilderDirty?: (dirty: boolean) => void;
  /** Server-rendered flows, so the list appears with the page immediately. */
  initialFlows?: FlowSummary[];
  /** Server-loaded flow context for the dedicated flow builder page. */
  initialBuilder?: {
    flowId: string;
    context: FlowDetailContext;
    variables: FlowBuilderVariables;
  };
}) {
  const router = useRouter();
  const [flows, setFlows] = useState<FlowSummary[]>(initialFlows ?? []);
  const [loading, setLoading] = useState(initialFlows === undefined);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newFlowName, setNewFlowName] = useState("");
  const [createError, setCreateError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleteUsedBy, setDeleteUsedBy] = useState<string[]>([]);
  const [deleting, setDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  async function refresh() {
    if (refreshing) return;
    setRefreshing(true);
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
      setRefreshing(false);
    }
  }

  useEffect(() => {
    if (initialBuilder) return;
    if (initialFlows !== undefined) return;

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
  }, [botId, initialFlows, initialBuilder]);

  function flowHref(flowId: string) {
    return `/dashboard/chatbots/${botId}/flows/${flowId}`;
  }

  function openCreate() {
    setNewFlowName("");
    setCreateError(null);
    setCreateOpen(true);
  }

  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newFlowName.trim();
    if (!name || creating) return;

    setCreating(true);
    setCreateError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/flows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        flow?: { id: string };
        error?: string;
      };
      if (!response.ok || !data.flow) {
        setCreateError(data.error || "Could not create the flow.");
        return;
      }
      setCreateOpen(false);
      router.push(flowHref(data.flow.id));
    } catch {
      setCreateError("Network error while creating the flow.");
    } finally {
      setCreating(false);
    }
  }

  async function toggleActive(flow: FlowSummary) {
    if (togglingId) return;
    setTogglingId(flow.id);
    setError(null);
    const nextActive = !flow.active;

    try {
      const response = await fetch(
        `/api/chatbots/${botId}/flows/${flow.id}/active`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active: nextActive }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        active?: boolean;
        error?: string;
      };
      if (!response.ok || typeof data.active !== "boolean") {
        setError(data.error || "Could not update the flow status.");
        return;
      }
      setFlows((current) =>
        current.map((entry) =>
          entry.id === flow.id
            ? { ...entry, active: Boolean(data.active) }
            : entry,
        ),
      );
    } catch {
      setError("Network error while updating the flow status.");
    } finally {
      setTogglingId(null);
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
      await refresh();
    } catch {
      setDeleteError("Network error while deleting the flow.");
    } finally {
      setDeleting(false);
    }
  }

  if (initialBuilder) {
    return (
      <FlowBuilder
        key={initialBuilder.flowId}
        botId={botId}
        flowId={initialBuilder.flowId}
        initialContext={initialBuilder.context}
        initialVariables={initialBuilder.variables}
        onDirtyChange={onBuilderDirty}
        onClose={() => router.push(`/dashboard/chatbots/${botId}/flows`)}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => void refresh()}
          disabled={refreshing}
          className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
        >
          <IconRefresh />
          {refreshing ? "Refreshing…" : "Refresh"}
        </button>
        <button
          type="button"
          className={primaryButtonClass}
          onClick={openCreate}
        >
          <IconPlus />
          New flow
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
            onClick={openCreate}
          >
            <IconPlus />
            Create the first flow
          </button>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-zinc-200">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wide text-zinc-500">
                <th className="w-[26%] px-5 py-3.5 font-medium">Name</th>
                <th className="px-5 py-3.5 font-medium">Trigger</th>
                <th className="px-5 py-3.5 font-medium">Nodes</th>
                <th className="px-5 py-3.5 font-medium">Status</th>
                <th className="px-5 py-3.5 font-medium">Last edited</th>
                <th className="px-5 py-3.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {flows.map((flow) => (
                <tr
                  key={flow.id}
                  className="transition hover:bg-zinc-50/70"
                >
                  <td className="w-[26%] p-0">
                    <Link
                      href={flowHref(flow.id)}
                      className="flex w-full items-center gap-3 px-5 py-3.5 text-left no-underline transition hover:bg-zinc-100"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700 ring-1 ring-brand-100">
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
                          <span className="block max-w-[260px] truncate font-medium text-zinc-900">
                            {flow.name}
                          </span>
                        </span>
                      </span>
                    </Link>
                  </td>

                  <td className="px-5 py-3.5">
                    <span
                      className="inline-block max-w-[260px] truncate rounded-full bg-zinc-100 px-2 py-0.5 text-xs font-medium text-zinc-600"
                      title={triggerSummary(flow)}
                    >
                      {triggerSummary(flow)}
                    </span>
                  </td>

                  <td className="whitespace-nowrap px-5 py-3.5 text-zinc-600">
                    {flow.stepCount}{" "}
                    {flow.stepCount === 1 ? "node" : "nodes"}
                  </td>

                  <td className="px-5 py-3.5">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ${
                        flow.active
                          ? "bg-emerald-100 text-emerald-700 ring-emerald-200"
                          : "bg-zinc-100 text-zinc-500 ring-zinc-200"
                      }`}
                    >
                      {flow.active ? "Active" : "Inactive"}
                    </span>
                  </td>

                  <td
                    className="whitespace-nowrap px-5 py-3.5 text-zinc-500"
                    title={new Date(flow.updatedAt).toLocaleString()}
                  >
                    {relativeTime(flow.updatedAt)}
                  </td>

                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-end gap-1.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={flow.active}
                        aria-label={`Turn ${flow.name} ${flow.active ? "off" : "on"}`}
                        title={
                          flow.active
                            ? "Disable this flow"
                            : "Enable this flow"
                        }
                        disabled={togglingId !== null}
                        onClick={() => void toggleActive(flow)}
                        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition disabled:cursor-not-allowed disabled:opacity-60 ${
                          flow.active
                            ? "border-emerald-500 bg-emerald-500"
                            : "border-zinc-300 bg-zinc-300"
                        }`}
                      >
                        <span
                          className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition ${
                            flow.active
                              ? "translate-x-[18px]"
                              : "translate-x-0.5"
                          }`}
                        />
                      </button>
                      <Link
                        href={flowHref(flow.id)}
                        className={`${smallButtonClass} no-underline`}
                      >
                        <IconPencil />
                        Edit
                      </Link>
                      <button
                        type="button"
                        className={deleteButtonClass}
                        onClick={() => openDelete(flow)}
                      >
                        <IconTrash />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {createOpen ? (
        <Modal
          onClose={() => {
            if (creating) return;
            setCreateOpen(false);
            setCreateError(null);
          }}
          labelledBy="create-flow-title"
          widthClass="max-w-md"
        >
          <form onSubmit={create} className="p-5">
            <h4
              id="create-flow-title"
              className="text-sm font-semibold text-zinc-900"
            >
              New flow
            </h4>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              Give this flow a name, then click Next to open its builder.
            </p>

            <label className="mt-4 block">
              <span className="mb-1 block text-xs font-medium text-zinc-700">
                Name
              </span>
              <input
                autoFocus
                value={newFlowName}
                onChange={(event) => setNewFlowName(event.target.value)}
                maxLength={80}
                placeholder="Book a demo"
                disabled={creating}
                className="w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-zinc-50"
              />
            </label>

            {createError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {createError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => {
                  if (creating) return;
                  setCreateOpen(false);
                  setCreateError(null);
                }}
                disabled={creating}
              >
                Cancel
              </button>
              <button
                type="submit"
                className={primaryButtonClass}
                disabled={creating || !newFlowName.trim()}
              >
                {creating ? "Creating…" : "Next"}
              </button>
            </div>
          </form>
        </Modal>
      ) : null}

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
