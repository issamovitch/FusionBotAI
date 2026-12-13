"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ShareDialog } from "@/components/chatbots/share-dialog";
import { RichMessage } from "@/components/blocks/rich-message";
import type { WorkflowBlock } from "@/lib/blocks/schema";
import { aiModelLabel } from "@/lib/ai/models";
import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconCode,
  IconGlobe,
  IconMail,
  IconPhone,
  IconPlus,
  IconRefresh,
  IconSend,
  IconShare,
  IconUpload,
  IconUser,
} from "@/components/ui/icons";
import { languageName, contactDisplayName, type ContactAttributeRow, type ContactRow } from "@/lib/contacts";
import type { ContactRunRow } from "@/lib/workflows/diagnostics";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { playMessageSound } from "@/lib/sound";
import { toastSuccess } from "@/lib/toast";

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

const labelCell = "flex items-center gap-2 text-sm font-medium text-zinc-700";

type MessageRole = "user" | "assistant" | "admin";

type Message = {
  id: string;
  role: MessageRole;
  content: string;
  senderName?: string | null;
  createdAt: string;
  tokensIn?: number;
  tokensOut?: number;
  /** Provider model id that answered this bot message. */
  aiModel?: string | null;
  blocks?: WorkflowBlock[];
  live?: boolean;
};

function formatDateTime(value: string): string {
  const date = new Date(value);
  const pad = (part: number) => String(part).padStart(2, "0");
  return `${pad(date.getMonth() + 1)}/${pad(date.getDate())}/${date.getFullYear()}, ${pad(
    date.getHours() % 12 || 12,
  )}:${pad(date.getMinutes())}:${pad(date.getSeconds())} ${
    date.getHours() >= 12 ? "PM" : "AM"
  }`;
}

function MetaRow({ label, value }: { label: string; value: string }) {
  return (
    <p className="text-xs leading-relaxed text-zinc-600">
      <span className="text-zinc-500">{label}: </span>
      {value}
    </p>
  );
}

export function ContactDetail({
  chatbot,
  contact,
  attributes: initialAttributes,
  messages,
  runs = [],
}: {
  chatbot: {
    id: string;
    publicId: string;
    name: string;
    avatarUrl: string | null;
    color: string;
  };
  contact: ContactRow;
  attributes: ContactAttributeRow[];
  messages: Message[];
  runs?: ContactRunRow[];
}) {
  const router = useRouter();
  const [firstName, setFirstName] = useState(contact.firstName ?? "");
  const [lastName, setLastName] = useState(contact.lastName ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [gender, setGender] = useState(contact.gender ?? "");
  const [notes, setNotes] = useState(contact.notes ?? "");
  const [avatar, setAvatar] = useState<string | null>(contact.avatarUrl);
  const [attributes, setAttributes] =
    useState<ContactAttributeRow[]>(initialAttributes);
  const [customFields, setCustomFields] = useState<Record<string, string>>(
    contact.customFields,
  );
  const [newAttributeName, setNewAttributeName] = useState("");
  const [newAttributeType, setNewAttributeType] = useState("text");
  const [addingAttribute, setAddingAttribute] = useState(false);
  const [attributeError, setAttributeError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thread, setThread] = useState<Message[]>(messages);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const accent = chatbot.color || "#6366f1";
  const botAvatar = chatbot.avatarUrl || "/fusionbot-logo.svg";
  const contactAvatar = avatar || "/fusionbot-logo.svg";
  const displayName = contactDisplayName({
    firstName: firstName || null,
    lastName: lastName || null,
    visitorId: contact.visitorId,
  });

  const [dialog, setDialog] = useState<{
    type: "code" | "share";
    title: string;
    description: string;
    value: string;
    openHref?: string;
  } | null>(null);

  function openCode() {
    const origin = window.location.origin;
    setDialog({
      type: "code",
      title: "Embed this chatbot",
      description:
        "Paste this snippet before the closing </body> tag on every page where the widget should appear.",
      value: `<script src="${origin}/widget.js" data-bot="${chatbot.publicId}" async></script>`,
    });
  }

  function openShare() {
    const origin = window.location.origin;
    setDialog({
      type: "share",
      title: "Share this chatbot",
      description:
        "Anyone with this link can open the chatbot on a full-screen page.",
      value: `${origin}/chatbot/${chatbot.publicId}`,
      openHref: `/chatbot/${chatbot.publicId}`,
    });
  }

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [thread]);

  function addMessage(message: Message) {
    setThread((current) => {
      const index = current.findIndex((entry) => entry.id === message.id);
      if (index === -1) return [...current, message];

      // Background updates (e.g. a link preview fetched after sending) arrive
      // with the same id: replace in place instead of appending a duplicate.
      const copy = current.slice();
      copy[index] = { ...copy[index], ...message, live: copy[index].live };
      return copy;
    });
  }

  async function refreshContact() {
    try {
      const response = await fetch(
        `/api/chatbots/${chatbot.id}/contacts/${contact.id}`,
        { cache: "no-store" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        contact?: ContactRow;
      };
      const fresh = data.contact;
      if (!response.ok || !fresh) return;

      setFirstName(fresh.firstName ?? "");
      setLastName(fresh.lastName ?? "");
      setEmail(fresh.email ?? "");
      setPhone(fresh.phone ?? "");
      setGender(fresh.gender ?? "");
      setNotes(fresh.notes ?? "");
      setCustomFields(fresh.customFields);
      if (fresh.avatarUrl) setAvatar(fresh.avatarUrl);
    } catch {
      // Live refresh is best-effort; the manual Refresh button still works.
    }
  }

  // Live conversation: visitor messages, bot replies and replies from other
  // dashboard tabs appear here without a refresh. Contact updates (an Ask
  // saving a field or attribute) arrive as `contacts` events without a role.
  useRealtime({
    tokenUrl: `/api/realtime/token?botId=${encodeURIComponent(
      chatbot.id,
    )}&contactId=${encodeURIComponent(contact.id)}`,
    onEvent: (event) => {
      if (event.type === "contacts") {
        if (event.contactId === contact.id && !event.role) {
          void refreshContact();
        }
        return;
      }
      if (event.contactId !== contact.id) return;
      if (event.message.role === "user") playMessageSound();
      const incoming = event.message;
      addMessage({
        id: incoming.id,
        role: incoming.role,
        content: incoming.content,
        senderName: incoming.senderName,
        createdAt: incoming.createdAt,
        tokensIn: incoming.tokensIn,
        tokensOut: incoming.tokensOut,
        aiModel: incoming.model ?? undefined,
        blocks: incoming.blocks,
        live: true,
      });
    },
  });

  const tokens = thread.reduce(
    (totals, message) => ({
      in: totals.in + (message.tokensIn ?? 0),
      out: totals.out + (message.tokensOut ?? 0),
    }),
    { in: 0, out: 0 },
  );

  async function patch(payload: Record<string, unknown>) {
    const response = await fetch(
      `/api/chatbots/${chatbot.id}/contacts/${contact.id}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      },
    );
    const data = (await response.json().catch(() => ({}))) as {
      error?: string;
      contact?: ContactRow;
    };
    if (!response.ok) {
      throw new Error(data.error || "Could not save this contact.");
    }
    return data.contact;
  }

  function onPickPhoto(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    if (!file.type.startsWith("image/")) {
      setError("Choose an image file (PNG, JPG, WEBP, GIF or SVG).");
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      setError("The photo must be smaller than 2 MB.");
      return;
    }

    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result ?? "");
      if (!dataUrl.startsWith("data:image/")) {
        setError("Could not read that image.");
        return;
      }

      setUploading(true);
      try {
        const saved = await patch({ avatarUrl: dataUrl });
        setAvatar(saved?.avatarUrl ?? dataUrl);
        toastSuccess("Contact photo updated.");
        router.refresh();
      } catch (cause) {
        setError(
          cause instanceof Error ? cause.message : "Could not save the photo.",
        );
      } finally {
        setUploading(false);
      }
    };
    reader.onerror = () => setError("Could not read that image.");
    reader.readAsDataURL(file);
  }

  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);

    try {
      await patch({
        firstName,
        lastName,
        email,
        phone,
        gender,
        notes,
        customFields,
      });
      toastSuccess("Contact saved.");
      router.refresh();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not save this contact.",
      );
    } finally {
      setSaving(false);
    }
  }

  async function addAttribute(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const name = newAttributeName.trim();
    if (!name || addingAttribute) return;

    setAddingAttribute(true);
    setAttributeError(null);

    try {
      const response = await fetch(
        `/api/chatbots/${chatbot.id}/attributes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, type: newAttributeType }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        attribute?: ContactAttributeRow;
      };

      if (!response.ok || !data.attribute) {
        setAttributeError(
          data.error || "Could not create this custom attribute.",
        );
        return;
      }

      setAttributes((current) => [...current, data.attribute!]);
      setCustomFields((current) => ({ ...current, [data.attribute!.id]: "" }));
      setNewAttributeName("");
      setNewAttributeType("text");
      toastSuccess("Custom attribute added.");
    } catch {
      setAttributeError("Network error. Please try again.");
    } finally {
      setAddingAttribute(false);
    }
  }

  async function reply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;

    setSending(true);
    setError(null);

    try {
      const response = await fetch(
        `/api/chatbots/${chatbot.id}/contacts/${contact.id}/messages`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ content }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        message?: Message;
      };

      if (!response.ok || !data.message) {
        setError(data.error || "Could not send this message.");
        return;
      }

      addMessage(data.message as Message);
      setDraft("");
      toastSuccess("Message sent.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="fb-fade-up space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={contactAvatar}
            alt=""
            className="h-11 w-11 shrink-0 rounded-full object-cover ring-1 ring-zinc-300"
          />
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">
              Contact: {displayName}
            </h1>
            <p className="mt-0.5 text-sm text-zinc-500">
              {chatbot.name} · {contact.channel}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/dashboard/chatbots/${chatbot.id}/contacts`}
            className="inline-flex w-fit items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 no-underline shadow-sm transition hover:bg-zinc-50"
          >
            <IconArrowLeft />
            Back
          </Link>
          <button
            type="button"
            onClick={openShare}
            className="inline-flex items-center gap-2 rounded-lg border border-zinc-300 bg-white px-4 py-2 text-sm font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-50"
          >
            <IconShare />
            Share
          </button>
          <button
            type="button"
            onClick={openCode}
            className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700"
          >
            <IconCode />
            Code
          </button>
        </div>
      </div>

      {dialog && (
        <ShareDialog
          key={dialog.type}
          title={dialog.title}
          description={dialog.description}
          value={dialog.value}
          openHref={dialog.openHref}
          onClose={() => setDialog(null)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-[380px_minmax(0,1fr)]">
        <section className="h-[740px] overflow-y-auto rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => router.refresh()}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              <IconRefresh />
              Refresh
            </button>
            <span className="inline-flex items-center gap-1.5 text-sm text-zinc-600">
              <IconGlobe />
              {contact.channel.charAt(0).toUpperCase() + contact.channel.slice(1)}
            </span>
          </div>

          <div className="mt-4 flex flex-col items-center text-center">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              className="sr-only"
              onChange={onPickPhoto}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={uploading}
              title="Change photo"
              className="group relative h-20 w-20 overflow-hidden rounded-full ring-1 ring-zinc-300 transition hover:ring-brand-400 disabled:cursor-wait"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={contactAvatar}
                alt=""
                className="h-full w-full object-cover"
              />
              <span className="absolute inset-0 flex items-center justify-center bg-zinc-950/45 text-white opacity-0 transition group-hover:opacity-100">
                <IconUpload />
              </span>
            </button>
            <p className="mt-3 text-base font-semibold text-zinc-900">
              {displayName}
            </p>
            <p className="text-xs text-zinc-500">
              {uploading ? "Uploading photo…" : "Click the photo to change it"}
            </p>
          </div>

          <form onSubmit={save} className="mt-4 space-y-3">
            <div className="grid grid-cols-[104px_1fr] items-center gap-3">
              <span className={labelCell}>
                <IconUser />
                First Name
              </span>
              <input
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                maxLength={80}
                placeholder="First name"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-[104px_1fr] items-center gap-3">
              <span className={labelCell}>
                <IconUser />
                Last Name
              </span>
              <input
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                maxLength={80}
                placeholder="Last name"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-[104px_1fr] items-center gap-3">
              <span className={labelCell}>
                <IconMail />
                Email
              </span>
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="visitor@example.com"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-[104px_1fr] items-center gap-3">
              <span className={labelCell}>
                <IconPhone />
                Phone
              </span>
              <input
                value={phone}
                onChange={(event) => setPhone(event.target.value)}
                maxLength={40}
                placeholder="Phone"
                className={inputClass}
              />
            </div>

            <div className="grid grid-cols-[104px_1fr] items-center gap-3">
              <span className={labelCell}>
                <IconGlobe />
                Language
              </span>
              <input
                value={languageName(contact.language)}
                readOnly
                disabled
                className={`${inputClass} bg-zinc-50 text-zinc-500`}
              />
            </div>

            <div className="grid grid-cols-[104px_1fr] items-center gap-3">
              <span className={labelCell}>
                <IconUser />
                Gender
              </span>
              <select
                value={gender}
                onChange={(event) => setGender(event.target.value)}
                className={inputClass}
              >
                <option value="">Gender</option>
                <option value="male">Male</option>
                <option value="female">Female</option>
                <option value="other">Other</option>
              </select>
            </div>

            {attributes.map((attribute) => (
              <div
                key={attribute.id}
                className="grid grid-cols-[104px_1fr] items-center gap-3"
              >
                <span
                  className={`${labelCell} truncate`}
                  title={attribute.name}
                >
                  <IconBolt />
                  {attribute.name}
                </span>
                <input
                  type={
                    attribute.type === "email"
                      ? "email"
                      : attribute.type === "number"
                        ? "number"
                        : attribute.type === "phone"
                          ? "tel"
                          : "text"
                  }
                  value={customFields[attribute.id] ?? ""}
                  onChange={(event) =>
                    setCustomFields((current) => ({
                      ...current,
                      [attribute.id]: event.target.value,
                    }))
                  }
                  maxLength={2000}
                  placeholder={attribute.name}
                  className={inputClass}
                />
              </div>
            ))}

            <div className="grid grid-cols-[104px_1fr] items-start gap-3">
              <span className={`${labelCell} mt-2.5`}>Notes</span>
              <textarea
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows={3}
                maxLength={2000}
                placeholder="Notes about this visitor"
                className={`${inputClass} resize-y`}
              />
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={saving}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              <IconCheck />
              {saving ? "Saving…" : "Save"}
            </button>
          </form>

          <form
            onSubmit={addAttribute}
            className="mt-4 space-y-2 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-200"
          >
            <p className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
              Custom attributes
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={newAttributeName}
                onChange={(event) => setNewAttributeName(event.target.value)}
                maxLength={60}
                placeholder="e.g. Company"
                aria-label="Custom attribute name"
                className={`${inputClass} min-w-0 flex-1`}
              />
              <select
                value={newAttributeType}
                onChange={(event) => setNewAttributeType(event.target.value)}
                aria-label="Custom attribute type"
                className={`${inputClass} w-28`}
              >
                <option value="text">Text</option>
                <option value="email">Email</option>
                <option value="phone">Phone</option>
                <option value="number">Number</option>
              </select>
              <button
                type="submit"
                disabled={addingAttribute || !newAttributeName.trim()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 shadow-sm transition hover:bg-zinc-100 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <IconPlus />
                {addingAttribute ? "Adding…" : "Add"}
              </button>
            </div>
            {attributes.length === 0 && (
              <p className="text-xs text-zinc-500">
                Add a field to store extra details collected by workflows.
              </p>
            )}
            {attributeError && (
              <p role="alert" className="text-xs text-red-600">
                {attributeError}
              </p>
            )}
          </form>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="space-y-1 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-200">
              <MetaRow label="IP Address" value={contact.ip ?? "—"} />
              <MetaRow label="Browser" value={contact.browser ?? "—"} />
              <MetaRow
                label="Browser Version"
                value={contact.browserVersion ?? "—"}
              />
              <MetaRow label="Platform" value={contact.platform ?? "—"} />
              <MetaRow
                label="Platform Version"
                value={contact.platformVersion ?? "—"}
              />
            </div>
            <div className="space-y-1 rounded-lg bg-zinc-50 p-3 ring-1 ring-zinc-200">
              <MetaRow
                label="Browser Language"
                value={contact.language || "en"}
              />
              <MetaRow label="Device" value={contact.device ?? "—"} />
              <MetaRow label="Mobile" value={contact.isMobile ? "Yes" : "No"} />
              <MetaRow label="Tablet" value={contact.isTablet ? "Yes" : "No"} />
              <MetaRow
                label="Desktop"
                value={contact.isDesktop ? "Yes" : "No"}
              />
            </div>
          </div>
        </section>

        <section className="flex h-[740px] flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <header
            className="flex flex-wrap items-center gap-3 px-4 py-3 text-white"
            style={{ backgroundColor: accent }}
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={botAvatar} alt="" className="h-full w-full object-cover" />
            </span>
            <span className="text-sm font-semibold">{chatbot.name}</span>
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-medium">
              <IconBolt />
              Tokens IN: {tokens.in} | OUT: {tokens.out}
            </span>
          </header>

          <div
            ref={listRef}
            className="flex-1 space-y-3 overflow-y-auto bg-zinc-50 px-4 py-4"
          >
            {thread.map((message) => {
              const fromUser = message.role === "user";
              const isAdmin = message.role === "admin";
              return (
                <div
                  key={message.id}
                  className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm ${
                    fromUser
                      ? "ml-auto rounded-br-md text-white"
                      : isAdmin
                        ? "rounded-bl-md border border-brand-200 bg-brand-50 text-zinc-800"
                        : "rounded-bl-md border border-zinc-200 bg-white text-zinc-800"
                  }`}
                  style={fromUser ? { backgroundColor: accent } : undefined}
                >
                  {fromUser ? (
                    <p className="whitespace-pre-wrap break-words">
                      {message.content}
                    </p>
                  ) : (
                    <RichMessage
                      blocks={message.blocks}
                      text={message.content}
                      accent={accent}
                      live={message.live}
                    />
                  )}
                  <p
                    className={`mt-1.5 flex flex-wrap items-center gap-1.5 text-[11px] ${
                      fromUser
                        ? "text-white/80"
                        : isAdmin
                          ? "text-brand-700"
                          : "text-violet-500"
                    }`}
                  >
                    {fromUser ? (
                      displayName
                    ) : isAdmin ? (
                      <>
                        <IconUser />
                        Admin
                        {message.senderName ? ` (${message.senderName})` : ""}
                      </>
                    ) : (
                      <>
                        <IconBolt />
                        Chatbot
                      </>
                    )}
                    <span
                      className={
                        fromUser ? "text-white/70" : "text-zinc-400"
                      }
                    >
                      · {formatDateTime(message.createdAt)}
                    </span>
                    {!fromUser &&
                      !isAdmin &&
                      (message.tokensIn ||
                        message.tokensOut ||
                        message.aiModel) && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
                          {message.tokensIn ?? 0} in / {message.tokensOut ?? 0} out
                          {(() => {
                            const label = aiModelLabel(message.aiModel);
                            return label ? ` · ${label}` : "";
                          })()}
                        </span>
                      )}
                  </p>
                </div>
              );
            })}

            {thread.length === 0 && (
              <p className="py-16 text-center text-sm text-zinc-500">
                No messages from this contact yet.
              </p>
            )}
          </div>

          <form
            onSubmit={reply}
            className="flex shrink-0 items-center gap-2 border-t border-zinc-200 bg-white p-2.5"
          >
            <input
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Reply as admin…"
              aria-label="Reply as admin"
              disabled={sending}
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-zinc-50"
            />
            <button
              type="submit"
              aria-label="Send reply"
              disabled={sending || !draft.trim()}
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
              style={{ backgroundColor: accent }}
            >
              <IconSend />
            </button>
          </form>
        </section>
      </div>

      <section className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <IconBolt />
              Workflow runs
            </h2>
            <p className="mt-0.5 text-xs text-zinc-500">
              Flows this conversation went through. Open a run to see its routing
              decision and every step.
            </p>
          </div>
        </div>

        {runs.length === 0 ? (
          <p className="mt-4 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-6 text-center text-xs text-zinc-500">
            This contact has not entered a workflow yet.
          </p>
        ) : (
          <ul className="mt-3 divide-y divide-zinc-100">
            {runs.map((run) => (
              <li
                key={run.id}
                className="flex flex-wrap items-center gap-2 py-2 text-xs text-zinc-600"
              >
                <Link
                  href={`/dashboard/chatbots/${chatbot.id}/flows?runs=1&run=${run.id}`}
                  className="font-semibold text-zinc-900 no-underline hover:text-brand-700"
                >
                  {run.workflowName}
                </Link>
                <span className="rounded-full bg-zinc-100 px-1.5 py-0.5 text-[10px] font-semibold capitalize text-zinc-600">
                  {run.status}
                </span>
                <span className="text-[11px] text-zinc-500">
                  {formatDateTime(run.startedAt)}
                </span>
                <Link
                  href={`/dashboard/chatbots/${chatbot.id}/flows?runs=1&run=${run.id}`}
                  className="ml-auto text-[11px] font-semibold text-brand-700 no-underline hover:underline"
                >
                  View timeline
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
