"use client";

import Link from "next/link";
import { useMemo, useState, type ReactNode } from "react";

import { ChatbotDialog, type AgencyOption } from "@/components/chatbots/chatbot-form";
import { deleteButtonClass } from "@/components/flows/ui";
import { Modal } from "@/components/ui/modal";
import {
  IconAlert,
  IconClock,
  IconCopy,
  IconEye,
  IconGrid,
  IconPencil,
  IconPlay,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconWarning,
  IconX,
} from "@/components/ui/icons";
import type { ChatbotRow, ChatbotStatus } from "@/lib/chatbots";
import { toastSuccess } from "@/lib/toast";

const STATUS_LABELS: Record<ChatbotStatus, string> = {
  queued: "Queued",
  crawling: "Crawling",
  ready: "In Trial",
  failed: "Failed",
};

const STATUS_BADGES: Record<ChatbotStatus, string> = {
  queued: "bg-amber-100 text-amber-700 ring-amber-200",
  crawling: "bg-sky-100 text-sky-700 ring-sky-200",
  ready: "bg-violet-100 text-violet-700 ring-violet-200",
  failed: "bg-red-100 text-red-700 ring-red-200",
};

function formatDate(value: string): string {
  return new Intl.DateTimeFormat("en", {
    day: "numeric",
    month: "short",
    year: "numeric",
  }).format(new Date(value));
}

function StatusBadge({ status }: { status: ChatbotStatus }) {
  return (
    <span
      className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ${STATUS_BADGES[status]}`}
    >
      {STATUS_LABELS[status]}
    </span>
  );
}

function RobotAvatar({ avatarUrl }: { avatarUrl: string | null }) {
  return (
    <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-zinc-300">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={avatarUrl || "/fusionbot-logo.svg"}
        alt=""
        className="h-full w-full object-cover"
      />
    </span>
  );
}

export function ChatbotTable({
  initialChatbots,
  agencies,
  isAdmin,
}: {
  initialChatbots: ChatbotRow[];
  agencies: AgencyOption[];
  isAdmin: boolean;
}) {
  const [chatbots, setChatbots] = useState(initialChatbots);
  const [statusFilter, setStatusFilter] = useState<"all" | ChatbotStatus>(
    "all",
  );
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ChatbotRow | null>(null);
  const [deleting, setDeleting] = useState<ChatbotRow | null>(null);
  const [duplicatingId, setDuplicatingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const counts = useMemo(() => {
    const base = {
      all: chatbots.length,
      queued: 0,
      crawling: 0,
      ready: 0,
      failed: 0,
    };
    for (const chatbot of chatbots) base[chatbot.status] += 1;
    return base;
  }, [chatbots]);

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return chatbots.filter((chatbot) => {
      if (statusFilter !== "all" && chatbot.status !== statusFilter) {
        return false;
      }
      if (!needle) return true;
      return (
        chatbot.name.toLowerCase().includes(needle) ||
        (chatbot.userEmail ?? "").toLowerCase().includes(needle)
      );
    });
  }, [chatbots, query, statusFilter]);

  function handleSaved(saved: ChatbotRow) {
    setChatbots((current) => {
      const exists = current.some((row) => row.id === saved.id);
      return exists
        ? current.map((row) => (row.id === saved.id ? saved : row))
        : [saved, ...current];
    });
    setCreating(false);
    setEditing(null);
  }

  function handleDeleted(id: string) {
    setChatbots((current) => current.filter((row) => row.id !== id));
    setDeleting(null);
  }

  async function duplicateChatbot(chatbot: ChatbotRow) {
    if (duplicatingId) return;
    setDuplicatingId(chatbot.id);
    setActionError(null);
    try {
      const response = await fetch(`/api/chatbots/${chatbot.id}/duplicate`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        chatbot?: ChatbotRow;
      };
      if (!response.ok || !data.chatbot) {
        setActionError(data.error || "Could not duplicate this chatbot.");
        return;
      }
      setChatbots((current) => [data.chatbot as ChatbotRow, ...current]);
      toastSuccess("Chatbot duplicated.");
    } catch {
      setActionError("Network error. Please try again.");
    } finally {
      setDuplicatingId(null);
    }
  }

  const filters: {
    id: "all" | ChatbotStatus;
    label: string;
    icon: ReactNode;
  }[] = [
    { id: "all", label: `All ${counts.all}`, icon: <IconGrid /> },
    { id: "ready", label: `In Trial ${counts.ready}`, icon: <IconPlay /> },
    { id: "queued", label: `Queued ${counts.queued}`, icon: <IconClock /> },
    {
      id: "crawling",
      label: `Crawling ${counts.crawling}`,
      icon: <IconRefresh />,
    },
    { id: "failed", label: `Failed ${counts.failed}`, icon: <IconAlert /> },
  ];

  return (
    <>
      <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
        <div className="flex flex-col gap-3 border-b border-zinc-200 px-4 py-4 lg:flex-row lg:items-center lg:justify-between sm:px-5">
          <div className="flex flex-wrap items-center gap-1.5">
            {filters.map((filter) => {
              const active = statusFilter === filter.id;
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setStatusFilter(filter.id)}
                  aria-pressed={active}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "bg-brand-600 text-white shadow-sm"
                      : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                  }`}
                >
                  {filter.icon}
                  {filter.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <label className="relative block">
              <span className="sr-only">Search chatbots</span>
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">
                <IconSearch />
              </span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search name"
                className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 sm:w-60"
              />
            </label>

            <button
              type="button"
              onClick={() => setCreating(true)}
              className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              <IconPlus />
              New chatbot
            </button>
          </div>
        </div>

        {actionError ? (
          <div
            role="alert"
            className="border-b border-red-200 bg-red-50 px-5 py-3 text-sm text-red-700"
          >
            {actionError}
          </div>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wide text-zinc-500">
                <th className="w-[20%] px-5 py-3 font-medium">Chatbot</th>
                <th className="px-5 py-3 font-medium">User</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 font-medium">Contacts</th>
                <th className="px-5 py-3 font-medium">Creation date</th>
                <th className="px-5 py-3 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visible.map((chatbot) => (
                <tr key={chatbot.id} className="transition hover:bg-zinc-50/70">
                  <td className="w-[20%] p-0">
                    <Link
                      href={`/dashboard/chatbots/${chatbot.id}`}
                      className="flex items-center gap-3 px-5 py-3.5 no-underline transition hover:bg-zinc-100"
                    >
                      <RobotAvatar avatarUrl={chatbot.avatarUrl} />
                      <span className="min-w-0">
                        <span className="flex items-center gap-2">
                          <span className="block max-w-[220px] truncate font-medium text-zinc-900">
                            {chatbot.name}
                          </span>
                          {chatbot.handoffContacts > 0 ? (
                            <span
                              className="inline-flex min-w-[20px] shrink-0 items-center justify-center rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm"
                              title={`${chatbot.handoffContacts} contact${
                                chatbot.handoffContacts === 1 ? "" : "s"
                              } in handoff mode`}
                              aria-label={`${chatbot.handoffContacts} contact${
                                chatbot.handoffContacts === 1 ? "" : "s"
                              } in handoff mode`}
                            >
                              {chatbot.handoffContacts > 99
                                ? "99+"
                                : chatbot.handoffContacts}
                            </span>
                          ) : null}
                        </span>
                        {!chatbot.active ? (
                          <span className="mt-0.5 inline-flex rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-zinc-500 ring-1 ring-zinc-200">
                            Inactive
                          </span>
                        ) : null}
                        {chatbot.description && (
                          <span className="mt-0.5 block max-w-[260px] truncate text-xs text-zinc-400">
                            {chatbot.description}
                          </span>
                        )}
                      </span>
                    </Link>
                  </td>
                  <td className="px-5 py-3.5 text-zinc-600">
                    {chatbot.userEmail ?? "—"}
                  </td>
                  <td className="px-5 py-3.5">
                    <StatusBadge status={chatbot.status} />
                  </td>
                  <td className="px-5 py-3.5 text-zinc-600">
                    {chatbot.contacts}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3.5 text-zinc-600">
                    {formatDate(chatbot.createdAt)}
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        href={`/dashboard/chatbots/${chatbot.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 no-underline transition hover:bg-zinc-50"
                      >
                        <IconEye />
                        Show
                      </Link>
                      <button
                        type="button"
                        onClick={() => setEditing(chatbot)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50"
                      >
                        <IconPencil />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void duplicateChatbot(chatbot)}
                        disabled={duplicatingId !== null}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <IconCopy />
                        {duplicatingId === chatbot.id
                          ? "Duplicating…"
                          : "Duplicate"}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(chatbot)}
                        className={deleteButtonClass}
                      >
                        <IconTrash />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr>
                  <td
                    colSpan={6}
                    className="px-5 py-12 text-center text-sm text-zinc-500"
                  >
                    {chatbots.length === 0
                      ? "No chatbots yet."
                      : "No chatbots match this search or filter."}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-zinc-200 px-5 py-3 text-xs text-zinc-500">
          Showing {visible.length} of {chatbots.length} chatbot
          {chatbots.length === 1 ? "" : "s"}
        </div>
      </section>

      {creating && (
        <ChatbotDialog
          key="create-chatbot"
          mode="create"
          agencies={agencies}
          isAdmin={isAdmin}
          onClose={() => setCreating(false)}
          onSaved={handleSaved}
        />
      )}

      {editing && (
        <ChatbotDialog
          key={`edit-${editing.id}`}
          mode="edit"
          chatbot={editing}
          agencies={agencies}
          isAdmin={isAdmin}
          onClose={() => setEditing(null)}
          onSaved={handleSaved}
        />
      )}

      {deleting && (
        <Modal
          key={`delete-${deleting.id}`}
          onClose={() => setDeleting(null)}
          labelledBy="delete-chatbot-title"
          widthClass="max-w-md"
        >
          <DeleteChatbotDialog
            chatbot={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={handleDeleted}
          />
        </Modal>
      )}
    </>
  );
}

function DeleteChatbotDialog({
  chatbot,
  onClose,
  onDeleted,
}: {
  chatbot: ChatbotRow;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirmDelete() {
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${chatbot.id}`, {
        method: "DELETE",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || "Could not delete this chatbot.");
        return;
      }

      onDeleted(chatbot.id);
      toastSuccess("Chatbot deleted successfully.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="px-5 py-5">
      <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-red-100">
        <IconWarning />
      </span>
      <h2
        id="delete-chatbot-title"
        className="mt-4 text-base font-semibold text-zinc-900"
      >
        Delete this chatbot?
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
        <span className="font-medium text-zinc-900">{chatbot.name}</span> will be
        permanently removed.
      </p>

      {chatbot.contacts > 0 && (
        <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700">
          This also deletes {chatbot.contacts} contact
          {chatbot.contacts === 1 ? "" : "s"}, messages and leads attached to
          it. This cannot be undone.
        </p>
      )}

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <div className="mt-5 flex justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2.5 text-sm font-semibold text-zinc-700 transition hover:bg-zinc-50"
        >
          <IconX />
          Cancel
        </button>
        <button
          type="button"
          onClick={confirmDelete}
          disabled={deleting}
          className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-red-700 disabled:cursor-not-allowed disabled:opacity-70"
        >
          <IconTrash />
          {deleting ? "Deleting…" : "Delete chatbot"}
        </button>
      </div>
    </div>
  );
}
