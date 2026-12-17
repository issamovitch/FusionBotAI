"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ShareDialog } from "@/components/chatbots/share-dialog";
import { AudioPlayer } from "@/components/flows/audio-player";
import { FlowMessage } from "@/components/flows/flow-message";
import { aiModelLabel } from "@/lib/ai/models";
import { safeMediaUrl } from "@/lib/flows/media";
import type { MessagePayload } from "@/lib/flows/message-payload";
import {
  IconArrowLeft,
  IconBolt,
  IconCheck,
  IconCode,
  IconGlobe,
  IconMail,
  IconPhone,
  IconRefresh,
  IconSend,
  IconShare,
  IconUpload,
  IconUser,
  IconX,
} from "@/components/ui/icons";
import {
  chatbotEmbedSnippet,
  chatbotShareLinks,
  type ChatbotShareLink,
} from "@/lib/chatbot-share";
import { languageName, contactDisplayName, type ContactRow } from "@/lib/contacts";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { playMessageSound } from "@/lib/sound";
import { toastSuccess } from "@/lib/toast";
import { useStickToBottom } from "@/lib/use-stick-to-bottom";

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
  live?: boolean;
  payload?: MessagePayload | null;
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
  messages,
}: {
  chatbot: {
    id: string;
    publicId: string;
    name: string;
    avatarUrl: string | null;
    color: string;
    welcomeMessage: string;
  };
  contact: ContactRow;
  messages: Message[];
}) {
  const router = useRouter();
  const [firstName, setFirstName] = useState(contact.firstName ?? "");
  const [lastName, setLastName] = useState(contact.lastName ?? "");
  const [email, setEmail] = useState(contact.email ?? "");
  const [phone, setPhone] = useState(contact.phone ?? "");
  const [gender, setGender] = useState(contact.gender ?? "");
  const [notes, setNotes] = useState(contact.notes ?? "");
  const [tags, setTags] = useState<string[]>(contact.tags ?? []);
  const [tagDraft, setTagDraft] = useState("");
  const [avatar, setAvatar] = useState<string | null>(contact.avatarUrl);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [thread, setThread] = useState<Message[]>(messages);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [handedOff, setHandedOff] = useState(Boolean(contact.handoffAt));
  const [handingBack, setHandingBack] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const replyInputRef = useRef<HTMLInputElement>(null);
  /** Focus the reply box again once sending releases it. */
  const refocusReplyRef = useRef(false);

  useStickToBottom(listRef, contentRef);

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
    value?: string;
    links?: ChatbotShareLink[];
    openHref?: string;
  } | null>(null);

  function openCode() {
    const origin = window.location.origin;
    setDialog({
      type: "code",
      title: "Embed this chatbot",
      description:
        "Paste this snippet before the closing </body> tag on every page where the widget should appear.",
      value: chatbotEmbedSnippet(origin, chatbot.publicId),
    });
  }

  function openShare() {
    const origin = window.location.origin;
    setDialog({
      type: "share",
      title: "Share this chatbot",
      description:
        "Use the widget page for the floating chat bubble, or the full-screen page for the chatbot alone.",
      links: chatbotShareLinks(origin, chatbot.publicId),
    });
  }

  useEffect(() => {
    if (sending || !refocusReplyRef.current) return;
    refocusReplyRef.current = false;
    replyInputRef.current?.focus();
  }, [sending]);

  useEffect(() => {
    window.dispatchEvent(new Event("fusionbot:handoff-changed"));
  }, [handedOff]);

  function addMessage(message: Message) {
    setThread((current) => {
      const index = current.findIndex((entry) => entry.id === message.id);
      if (index === -1) return [...current, message];

      // Same id means an update (e.g. a duplicate echo), not a new bubble:
      // replace it in place.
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
      setTags(fresh.tags ?? []);
      if (fresh.avatarUrl) setAvatar(fresh.avatarUrl);
      setHandedOff(Boolean(fresh.handoffAt));
    } catch {
      // Live refresh is best-effort; the manual Refresh button still works.
    }
  }

  // Live conversation: visitor messages, bot replies and replies from other
  // dashboard tabs appear here without a refresh.
  useRealtime({
    tokenUrl: `/api/realtime/token?botId=${encodeURIComponent(
      chatbot.id,
    )}&contactId=${encodeURIComponent(contact.id)}`,
    onEvent: (event) => {
      if (event.type === "conversation_deleted") {
        if (event.contactId === contact.id) {
          const welcome = chatbot.welcomeMessage.trim();
          setThread(
            welcome
              ? [
                  {
                    id: "welcome",
                    role: "assistant",
                    content: welcome,
                    senderName: null,
                    createdAt: new Date().toISOString(),
                    tokensIn: 0,
                    tokensOut: 0,
                    live: true,
                  },
                ]
              : [],
          );
        }
        return;
      }
      if (event.type === "contacts") {
        if (event.contactId === contact.id && !event.role) {
          void refreshContact();
        }
        return;
      }
      if (event.type !== "message") return;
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
        payload: incoming.payload ?? null,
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

  function addTag() {
    const value = tagDraft.trim();
    if (!value || tags.length >= 30) return;
    if (
      tags.some((tag) => tag.toLowerCase() === value.toLowerCase())
    ) {
      setTagDraft("");
      return;
    }
    setTags([...tags, value.slice(0, 40)]);
    setTagDraft("");
  }

  function removeTag(tag: string) {
    setTags((current) => current.filter((entry) => entry !== tag));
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
        tags,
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

  async function handBack() {
    if (handingBack) return;
    setHandingBack(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${chatbot.id}/contacts/${contact.id}/handoff`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(data.error || "Could not hand the chat back.");
      }
      setHandedOff(false);
      toastSuccess("Handed back to the bot.");
    } catch (handBackError) {
      setError(
        handBackError instanceof Error
          ? handBackError.message
          : "Could not hand the chat back.",
      );
    } finally {
      setHandingBack(false);
    }
  }

  async function reply(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const content = draft.trim();
    if (!content || sending) return;

    refocusReplyRef.current = true;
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
            <h1 className="flex items-center gap-2 text-xl font-semibold tracking-tight text-zinc-900 sm:text-2xl">
              <span>Contact: {displayName}</span>
              {handedOff ? (
                <span
                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full bg-red-500 ring-2 ring-red-100"
                  title="Contact is in handoff mode"
                  aria-label="Contact is in handoff mode"
                />
              ) : null}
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
          links={dialog.links}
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

            <div className="grid grid-cols-[104px_1fr] items-start gap-3">
              <span className={`${labelCell} mt-2.5`}>Tags</span>
              <div className="space-y-2">
                {tags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5">
                    {tags.map((tag) => (
                      <span
                        key={tag}
                        className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-xs font-medium text-zinc-700 ring-1 ring-zinc-200"
                      >
                        {tag}
                        <button
                          type="button"
                          onClick={() => removeTag(tag)}
                          aria-label={`Remove tag ${tag}`}
                          className="rounded-full p-0.5 text-zinc-400 transition hover:bg-zinc-200 hover:text-zinc-700"
                        >
                          <IconX />
                        </button>
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-zinc-400">No tags yet.</p>
                )}

                <div className="flex items-center gap-1.5">
                  <input
                    value={tagDraft}
                    onChange={(event) => setTagDraft(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        addTag();
                      }
                    }}
                    maxLength={40}
                    placeholder="Add a tag"
                    aria-label="Add a tag"
                    className={`${inputClass} !py-2`}
                  />
                  <button
                    type="button"
                    onClick={addTag}
                    disabled={!tagDraft.trim() || tags.length >= 30}
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Add
                  </button>
                </div>
              </div>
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

          {handedOff ? (
            <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-800">
              <IconUser />
              <span className="font-semibold">Handed off to a human.</span>
              <span>The bot is paused for this contact.</span>
              <button
                type="button"
                onClick={() => void handBack()}
                disabled={handingBack}
                className="ml-auto rounded-md border border-amber-300 bg-white px-2 py-1 text-[10px] font-semibold text-amber-800 transition hover:bg-amber-100 disabled:opacity-50"
              >
                {handingBack ? "Handing back…" : "Hand back to bot"}
              </button>
            </div>
          ) : null}

          <div
            ref={listRef}
            className="scroll-auto flex-1 overflow-y-auto bg-zinc-50 px-4 py-4 [overflow-anchor:none]"
          >
            <div ref={contentRef} className="space-y-3">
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
                    message.payload?.kind === "audio" ? (
                      <div className="space-y-1.5">
                        {safeMediaUrl(message.payload.url) ? (
                          <AudioPlayer
                            src={safeMediaUrl(message.payload.url) ?? ""}
                            duration={message.payload.duration}
                            className="max-w-[240px]"
                          />
                        ) : null}
                        <p className="whitespace-pre-wrap break-words">
                          {message.content || "No transcript available."}
                        </p>
                      </div>
                    ) : (
                      <p className="whitespace-pre-wrap break-words">
                        {message.content}
                      </p>
                    )
                  ) : (
                    <FlowMessage
                      text={message.content}
                      payload={message.payload}
                      accent={accent}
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
          </div>

          <form
            onSubmit={reply}
            className="flex shrink-0 items-center gap-2 border-t border-zinc-200 bg-white p-2.5"
          >
            <input
              ref={replyInputRef}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              placeholder="Reply as admin…"
              aria-label="Reply as admin"
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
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
    </div>
  );
}
