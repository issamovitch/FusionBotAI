"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useState } from "react";

import {
  IconCopy,
  IconPencil,
  IconPlay,
  IconPlus,
  IconTrash,
  IconWarning,
} from "@/components/ui/icons";
import { Modal } from "@/components/ui/modal";
import { RunLogs } from "@/components/workflows/run-logs";
import {
  Toggle,
  dangerButtonClass,
  inputClass,
  primaryButtonClass,
  relativeTime,
  smallButtonClass,
} from "@/components/workflows/ui";
import { toastSuccess } from "@/lib/toast";
import {
  triggerSummary,
  type WorkflowSummary,
} from "@/lib/workflows/builder";

/**
 * React Flow is browser-only and heavy: load it on demand so the Flows list and
 * every other dashboard tab stay light (and server rendering never sees it).
 */
const WorkflowBuilder = dynamic(
  () =>
    import("@/components/workflows/workflow-builder").then(
      (module) => module.WorkflowBuilder,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-[420px] items-center justify-center rounded-2xl border border-zinc-200 bg-white text-sm text-zinc-500">
        Loading the builder…
      </div>
    ),
  },
);

async function fetchWorkflows(botId: string): Promise<WorkflowSummary[]> {
  const response = await fetch(`/api/chatbots/${botId}/workflows`, {
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as {
    workflows?: WorkflowSummary[];
    error?: string;
  };
  if (!response.ok) throw new Error(data.error || "Could not load workflows.");
  return data.workflows ?? [];
}

export function FlowsPanel({
  botId,
  initialView = "workflows",
  initialRunId = null,
  onBuilderDirty,
}: {
  botId: string;
  initialView?: "workflows" | "runs";
  initialRunId?: string | null;
  /** Told when the open builder has unsaved edits (tab-switch guard). */
  onBuilderDirty?: (dirty: boolean) => void;
}) {
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [view, setView] = useState<"workflows" | "runs">(initialView);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<WorkflowSummary | null>(
    null,
  );

  const load = useCallback(async () => {
    setError(null);
    try {
      setWorkflows(await fetchWorkflows(botId));
    } catch (error) {
      setError(
        error instanceof Error ? error.message : "Could not load workflows.",
      );
    } finally {
      setLoading(false);
    }
  }, [botId]);

  useEffect(() => {
    let cancelled = false;

    fetchWorkflows(botId)
      .then((rows) => {
        if (!cancelled) setWorkflows(rows);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setError(
          error instanceof Error ? error.message : "Could not load workflows.",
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
    const name = newName.trim();
    if (!name) return;

    setBusy("create");
    setCreateError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/workflows`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, triggerType: "intent" }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        workflow?: { id: string };
        error?: string;
      };

      if (!response.ok || !data.workflow) {
        setCreateError(
          data.error ||
            `Could not create the workflow (HTTP ${response.status}).`,
        );
        return;
      }

      setCreating(false);
      setNewName("");
      toastSuccess("Workflow created. Add steps, then save to make it live.");
      setOpenId(data.workflow.id);
      await load();
    } catch {
      setCreateError("Network error while creating the workflow.");
    } finally {
      setBusy(null);
    }
  }

  async function toggleActive(workflow: WorkflowSummary) {
    setBusy(`active:${workflow.id}`);
    setWorkflows((current) =>
      current.map((entry) =>
        entry.id === workflow.id ? { ...entry, active: !entry.active } : entry,
      ),
    );

    try {
      const response = await fetch(
        `/api/chatbots/${botId}/workflows/${workflow.id}`,
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ active: !workflow.active }),
        },
      );
      if (!response.ok) {
        setWorkflows((current) =>
          current.map((entry) =>
            entry.id === workflow.id
              ? { ...entry, active: workflow.active }
              : entry,
          ),
        );
        setError("Could not change the active state.");
        return;
      }

      // Conflicts depend on which flows are live, so ask the server again.
      await load();
    } catch {
      setError("Network error while updating the workflow.");
    } finally {
      setBusy(null);
    }
  }

  async function duplicate(workflow: WorkflowSummary) {
    setBusy(`duplicate:${workflow.id}`);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/workflows/${workflow.id}/duplicate`,
        { method: "POST" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        workflow?: { id: string };
        error?: string;
      };
      if (!response.ok || !data.workflow) {
        setError(data.error || "Could not duplicate the workflow.");
        return;
      }
      toastSuccess("Workflow duplicated (inactive). Turn it on when ready.");
      await load();
    } catch {
      setError("Network error while duplicating.");
    } finally {
      setBusy(null);
    }
  }

  async function remove(workflow: WorkflowSummary) {
    setBusy(`delete:${workflow.id}`);
    setDeleteError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/workflows/${workflow.id}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        setDeleteError(
          data.error || `Could not delete the workflow (HTTP ${response.status}).`,
        );
        return;
      }
      toastSuccess("Workflow deleted.");
      setConfirmDelete(null);
      await load();
    } catch {
      setDeleteError("Network error while deleting.");
    } finally {
      setBusy(null);
    }
  }

  if (openId) {
    return (
      <WorkflowBuilder
        botId={botId}
        workflowId={openId}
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
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-zinc-900">
              {view === "workflows" ? "Workflows" : "Run logs"}
            </h3>
            <div className="flex items-center gap-0.5 rounded-lg bg-zinc-100 p-0.5">
              {(["workflows", "runs"] as const).map((entry) => (
                <button
                  key={entry}
                  type="button"
                  onClick={() => setView(entry)}
                  aria-pressed={view === entry}
                  className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                    view === entry
                      ? "bg-white text-zinc-900 shadow-sm"
                      : "text-zinc-500 hover:text-zinc-700"
                  }`}
                >
                  {entry === "workflows" ? "Workflows" : "Run logs"}
                </button>
              ))}
            </div>
          </div>
          <p className="mt-0.5 text-xs leading-5 text-zinc-500">
            {view === "workflows"
              ? "Build conversation flows the AI can run. Saving makes a flow live immediately; visitors already in it continue with the updated steps."
              : "Every time a visitor enters a workflow: the routing decision, each step and its data. Click a run for the timeline."}
          </p>
        </div>
        {view === "workflows" ? (
          <button
            type="button"
            className={primaryButtonClass}
            onClick={() => {
              setCreateError(null);
              setCreating(true);
            }}
          >
            <IconPlus />
            New workflow
          </button>
        ) : null}
      </div>

      {view === "runs" ? (
        <RunLogs
          botId={botId}
          workflows={workflows}
          initialRunId={initialRunId}
        />
      ) : (
        <>
      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
          {error}
        </p>
      ) : null}

      {loading ? (
        <p className="rounded-xl border border-zinc-200 bg-white px-4 py-8 text-center text-sm text-zinc-500">
          Loading workflows…
        </p>
      ) : workflows.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-10 text-center">
          <p className="text-sm font-semibold text-zinc-800">
            No workflows yet
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-5 text-zinc-500">
            Start with a flow that greets new visitors, answers pricing
            questions or collects a booking. Add steps and save: the flow goes
            live immediately.
          </p>
          <button
            type="button"
            className={`${primaryButtonClass} mt-3`}
            onClick={() => {
              setCreateError(null);
              setCreating(true);
            }}
          >
            <IconPlus />
            Create the first workflow
          </button>
        </div>
      ) : (
        <ul className="space-y-2">
          {workflows.map((workflow) => (
            <li
              key={workflow.id}
              className="rounded-xl border border-zinc-200 bg-white p-3 shadow-sm transition hover:border-brand-200"
            >
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => setOpenId(workflow.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 text-left"
                >
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand-50 text-brand-700">
                    <IconPlay />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-zinc-900">
                      {workflow.name}
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                      <span
                        className="max-w-[320px] truncate rounded-full bg-zinc-100 px-1.5 py-0.5 font-medium text-zinc-600"
                        title={triggerSummary(workflow)}
                      >
                        {triggerSummary(workflow)}
                      </span>
                      <span>{workflow.stepCount} steps</span>
                      <span>· edited {relativeTime(workflow.updatedAt)}</span>
                    </span>
                  </span>
                </button>

                <div className="flex items-center gap-3">
                  {workflow.conflicts.length > 0 ? (
                    <span
                      title={workflow.conflicts.join("\n")}
                      className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-800 ring-1 ring-amber-200"
                    >
                      <IconWarning />
                      Trigger conflict
                    </span>
                  ) : null}
                  <Toggle
                    checked={workflow.active}
                    onChange={() => void toggleActive(workflow)}
                    label={`Active ${workflow.name}`}
                    disabled={busy === `active:${workflow.id}`}
                  />
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => setOpenId(workflow.id)}
                  >
                    <IconPencil />
                    Edit
                  </button>
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => void duplicate(workflow)}
                    disabled={busy === `duplicate:${workflow.id}`}
                  >
                    <IconCopy />
                    Duplicate
                  </button>
                  <button
                    type="button"
                    className={smallButtonClass}
                    onClick={() => {
                      setDeleteError(null);
                      setConfirmDelete(workflow);
                    }}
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

        </>
      )}

      {creating ? (
        <Modal
          onClose={() => setCreating(false)}
          labelledBy="new-workflow-title"
          widthClass="max-w-md"
        >
          <div className="p-5">
            <h4
              id="new-workflow-title"
              className="text-sm font-semibold text-zinc-900"
            >
              New workflow
            </h4>
            <p className="mt-1 text-xs leading-5 text-zinc-500">
              It starts empty and answers nothing until you add steps and save
              it. The Start node in the builder sets its trigger.
            </p>

            <div className="mt-4 space-y-3">
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-zinc-600">
                  Name
                </span>
                <input
                  autoFocus
                  value={newName}
                  onChange={(event) => setNewName(event.target.value)}
                  maxLength={80}
                  placeholder="Book a demo"
                  className={inputClass}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") void create();
                  }}
                />
              </label>
            </div>

            {createError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
              >
                {createError}
              </p>
            ) : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => {
                  setCreating(false);
                  setCreateError(null);
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                className={primaryButtonClass}
                onClick={() => void create()}
                disabled={!newName.trim() || busy === "create"}
              >
                {busy === "create" ? "Creating…" : "Create workflow"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}

      {confirmDelete ? (
        <Modal
          onClose={() => setConfirmDelete(null)}
          labelledBy="delete-workflow-title"
          widthClass="max-w-sm"
        >
          <div className="p-5">
            <p
              id="delete-workflow-title"
              className="text-sm font-semibold text-zinc-900"
            >
              Delete “{confirmDelete.name}”?
            </p>
            <p className="mt-1 text-xs leading-5 text-zinc-600">
              Its runs are removed too. Visitors in this flow return to normal
              AI answers.
            </p>

            {deleteError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-5 text-red-700"
              >
                {deleteError}
              </p>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => setConfirmDelete(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className={dangerButtonClass}
                onClick={() => void remove(confirmDelete)}
                disabled={busy === `delete:${confirmDelete.id}`}
              >
                <IconTrash />
                Delete
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
