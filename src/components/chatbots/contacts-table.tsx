"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { deleteButtonClass } from "@/components/flows/ui";
import { Modal } from "@/components/ui/modal";
import {
  IconEye,
  IconGlobe,
  IconRefresh,
  IconTrash,
  IconWarning,
  IconX,
} from "@/components/ui/icons";
import { languageName, type ContactRow } from "@/lib/contacts";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { playMessageSound } from "@/lib/sound";
import { toastSuccess } from "@/lib/toast";

function relativeTime(value: string): string {
  const diff = Date.now() - new Date(value).getTime();
  const minutes = Math.floor(diff / 60000);

  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;

  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} day${days === 1 ? "" : "s"} ago`;

  const months = Math.floor(days / 30);
  if (months < 12) return `${months} month${months === 1 ? "" : "s"} ago`;

  const years = Math.floor(months / 12);
  return `${years} year${years === 1 ? "" : "s"} ago`;
}

function formatDateTime(value: string): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate(),
  )} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(
    date.getSeconds(),
  )}`;
}

export function ContactsTable({
  chatbotId,
  initialContacts,
}: {
  chatbotId: string;
  initialContacts: ContactRow[];
}) {
  const [contacts, setContacts] = useState(initialContacts);
  const [refreshing, setRefreshing] = useState(false);
  const [deleting, setDeleting] = useState<ContactRow | null>(null);
  const [error, setError] = useState<string | null>(null);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function refresh(silent = false) {
    if (!silent) setRefreshing(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${chatbotId}/contacts`);
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        contacts?: ContactRow[];
      };

      if (!response.ok || !data.contacts) {
        setError(data.error || "Could not load contacts.");
        return;
      }

      setContacts(data.contacts);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      if (!silent) setRefreshing(false);
    }
  }

  // A visitor writing (or an admin replying) publishes a contact-list event;
  // coalesce bursts of messages into a single refetch.
  useRealtime({
    tokenUrl: `/api/realtime/token?botId=${encodeURIComponent(chatbotId)}`,
    onEvent: (event) => {
      if (event.type === "contacts" && event.role === "user") {
        playMessageSound();
      }
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => {
        void refresh(true);
      }, 400);
    },
  });

  useEffect(() => {
    return () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    };
  }, []);

  function handleDeleted(id: string) {
    setContacts((current) => current.filter((row) => row.id !== id));
    setDeleting(null);
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => refresh()}
            disabled={refreshing}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
          >
            <IconRefresh />
            {refreshing ? "Refreshing…" : "Refresh"}
          </button>

          <span className="text-xs text-zinc-500">
            {contacts.length} contact{contacts.length === 1 ? "" : "s"}
          </span>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
          >
            {error}
          </div>
        )}

        <div className="overflow-x-auto rounded-xl border border-zinc-200">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead>
              <tr className="border-b border-zinc-200 bg-zinc-50/80 text-xs uppercase tracking-wide text-zinc-500">
                <th className="w-[20%] px-5 py-3.5 font-medium">Name</th>
                <th className="px-5 py-3.5 font-medium">Channel</th>
                <th className="px-5 py-3.5 font-medium">Language</th>
                <th className="px-5 py-3.5 font-medium">Messages</th>
                <th className="px-5 py-3.5 font-medium">Last seen</th>
                <th className="px-5 py-3.5 font-medium">Creation date</th>
                <th className="px-5 py-3.5 text-right font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {contacts.map((contact) => (
                <tr
                  key={contact.id}
                  className="transition hover:bg-zinc-50/70"
                >
                  <td className="w-[20%] p-0">
                    <Link
                      href={`/dashboard/chatbots/${chatbotId}/contacts/${contact.id}`}
                      className="flex items-center gap-3 px-5 py-3.5 no-underline transition hover:bg-zinc-100"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full ring-1 ring-zinc-300">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={contact.avatarUrl || "/fusionbot-logo.svg"}
                          alt=""
                          className="h-full w-full object-cover"
                        />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1.5">
                          <span className="block max-w-[220px] truncate font-medium text-zinc-900">
                            {contact.displayName}
                          </span>
                          {contact.handoffAt ? (
                            <span className="shrink-0 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-amber-800 ring-1 ring-amber-200">
                              Needs human
                            </span>
                          ) : null}
                        </span>
                        {contact.email && (
                          <span className="mt-0.5 block max-w-[260px] truncate text-xs text-zinc-400">
                            {contact.email}
                          </span>
                        )}
                        {contact.tags.length > 0 && (
                          <span className="mt-1 flex max-w-[260px] flex-wrap gap-1">
                            {contact.tags.map((tag) => (
                              <span
                                key={tag}
                                className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium leading-none text-zinc-600 ring-1 ring-zinc-200"
                              >
                                {tag}
                              </span>
                            ))}
                          </span>
                        )}
                      </span>
                    </Link>
                  </td>
                  <td className="px-5 py-3.5 text-zinc-600">
                    <span className="inline-flex items-center gap-1.5">
                      <IconGlobe />
                      {contact.channel
                        ? contact.channel.charAt(0).toUpperCase() +
                          contact.channel.slice(1)
                        : "Web"}
                    </span>
                  </td>
                  <td className="px-5 py-3.5 text-zinc-600">
                    {languageName(contact.language)}
                  </td>
                  <td className="px-5 py-3.5 text-zinc-600">
                    {contact.messages}
                  </td>
                  <td
                    className="whitespace-nowrap px-5 py-3.5 text-zinc-600"
                    title={formatDateTime(contact.lastSeen)}
                  >
                    {relativeTime(contact.lastSeen)}
                  </td>
                  <td className="whitespace-nowrap px-5 py-3.5 text-zinc-600">
                    <span className="block text-xs text-zinc-500">
                      {relativeTime(contact.firstSeen)}
                    </span>
                    <span className="text-sm">
                      {formatDateTime(contact.firstSeen)}
                    </span>
                  </td>
                  <td className="px-5 py-3.5">
                    <div className="flex items-center justify-end gap-2">
                      <Link
                        href={`/dashboard/chatbots/${chatbotId}/contacts/${contact.id}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-zinc-700 no-underline transition hover:bg-zinc-50"
                      >
                        <IconEye />
                        Show
                      </Link>
                      <button
                        type="button"
                        onClick={() => setDeleting(contact)}
                        className={deleteButtonClass}
                      >
                        <IconTrash />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {contacts.length === 0 && (
                <tr>
                  <td
                    colSpan={7}
                    className="px-5 py-12 text-center text-sm text-zinc-500"
                  >
                    No contacts yet. Visitors appear here after they open the
                    widget.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {deleting && (
        <Modal
          key={`delete-${deleting.id}`}
          onClose={() => setDeleting(null)}
          labelledBy="delete-contact-title"
          widthClass="max-w-md"
        >
          <DeleteContactDialog
            chatbotId={chatbotId}
            contact={deleting}
            onClose={() => setDeleting(null)}
            onDeleted={handleDeleted}
          />
        </Modal>
      )}
    </>
  );
}

function DeleteContactDialog({
  chatbotId,
  contact,
  onClose,
  onDeleted,
}: {
  chatbotId: string;
  contact: ContactRow;
  onClose: () => void;
  onDeleted: (id: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  async function confirmDelete() {
    setDeleting(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${chatbotId}/contacts/${contact.id}`,
        { method: "DELETE" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || "Could not delete this contact.");
        return;
      }

      onDeleted(contact.id);
      toastSuccess("Contact deleted successfully.");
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
        id="delete-contact-title"
        className="mt-4 text-base font-semibold text-zinc-900"
      >
        Delete this contact?
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
        <span className="font-medium text-zinc-900">{contact.displayName}</span>{" "}
        will be removed together with their messages. This cannot be undone.
      </p>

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
          {deleting ? "Deleting…" : "Delete contact"}
        </button>
      </div>
    </div>
  );
}
