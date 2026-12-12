"use client";

import { useEffect, useRef, useState } from "react";

import { RichMessage } from "@/components/blocks/rich-message";
import type { WorkflowBlock } from "@/lib/blocks/schema";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { useRealtime } from "@/lib/realtime/use-realtime";

export type PublicChatbot = {
  name: string;
  avatarUrl: string | null;
  welcomeMessage: string;
  color: string;
  language: string;
};

type Message = {
  key: string;
  id?: string;
  text: string;
  from: "bot" | "user";
  blocks?: WorkflowBlock[];
  live?: boolean;
};

const YEAR_MS = 365 * 24 * 60 * 60 * 1000;

function newId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `i${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

/** Standalone page: the same cb_vid contract as the embed script. */
function localVisitorId(): string {
  try {
    const raw = window.localStorage.getItem("cb_vid");
    if (raw) {
      const saved = JSON.parse(raw) as { id?: unknown; t?: unknown };
      if (
        typeof saved.id === "string" &&
        typeof saved.t === "number" &&
        Date.now() - saved.t < YEAR_MS
      ) {
        window.localStorage.setItem(
          "cb_vid",
          JSON.stringify({ id: saved.id, t: Date.now() }),
        );
        return saved.id;
      }
    }
  } catch {
    /* fall through and create a new id */
  }

  const id =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `v${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  try {
    window.localStorage.setItem("cb_vid", JSON.stringify({ id, t: Date.now() }));
  } catch {
    /* storage blocked */
  }
  return id;
}

export function ChatPage({
  bot,
  publicId,
  embed = false,
  visitorId,
}: {
  bot: PublicChatbot;
  publicId: string;
  embed?: boolean;
  visitorId?: string | null;
}) {
  const [messages, setMessages] = useState<Message[]>([
    { key: "welcome", text: bot.welcomeMessage, from: "bot" },
  ]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  // The visitor id lives in localStorage, so resolve it on the client only.
  const [visitor] = useState<string | null>(() =>
    visitorId ?? (typeof window === "undefined" ? null : localVisitorId()),
  );
  const [contactId, setContactId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const accent = bot.color || "#6366f1";

  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [messages, sending]);

  // Load the visitor's previous messages so a reload keeps the thread.
  useEffect(() => {
    if (!visitor) return;
    let cancelled = false;

    fetch(
      `/api/chat?botId=${encodeURIComponent(publicId)}&visitorId=${encodeURIComponent(
        visitor,
      )}&channel=web`,
    )
      .then((response) => (response.ok ? response.json() : null))
      .then(
        (
          data:
            | {
                contactId?: string | null;
                messages?: {
                  id: string;
                  role: string;
                  content: string;
                  blocks?: WorkflowBlock[];
                }[];
              }
            | null,
        ) => {
          if (cancelled) return;
          setContactId(data?.contactId ?? null);
          const history = data?.messages ?? [];
          if (history.length === 0) return;

          setMessages((current) => {
            // Don't clobber a message the visitor already sent.
            if (current.length > 1) return current;
            return history.map((message) => ({
              key: message.id,
              id: message.id,
              text: message.content,
              from: message.role === "user" ? "user" : "bot",
              blocks: message.blocks,
              live: false,
            }));
          });
        },
      )
      .catch(() => {
        /* history is optional */
      });

    return () => {
      cancelled = true;
    };
  }, [publicId, visitor]);

  function applyIncoming(message: RealtimeMessage) {
    setMessages((current) => {
      const index = current.findIndex(
        (entry) =>
          entry.id === message.id ||
          (message.clientId ? entry.key === `local:${message.clientId}` : false),
      );

      const next: Message = {
        key: message.id,
        id: message.id,
        text: message.content,
        from: message.role === "user" ? "user" : "bot",
        blocks: message.blocks,
        live: true,
      };

      if (index === -1) return [...current, next];

      // Same id means an update (e.g. a duplicate echo or a link preview
      // fetched after sending), not a new bubble: replace in place and keep
      // the current animation state so typing delays are not replayed.
      const copy = current.slice();
      copy[index] = { ...next, live: current[index].live };
      return copy;
    });
  }

  // Live conversation: admin replies and bot replies arrive instantly, and
  // the visitor's own messages are echoed to any other open widget tab.
  useRealtime({
    tokenUrl: visitor
      ? `/api/realtime/visitor?botId=${encodeURIComponent(
          publicId,
        )}&visitorId=${encodeURIComponent(visitor)}&channel=web`
      : null,
    enabled: Boolean(visitor && contactId),
    onEvent: (event) => {
      if (event.type !== "message") return;
      if (contactId && event.contactId !== contactId) return;
      applyIncoming(event.message);
    },
  });

  function close() {
    if (window.parent !== window) {
      window.parent.postMessage({ type: "fusionbot:close" }, "*");
    }
  }

  function addMessage(text: string, from: "bot" | "user", key = newId()) {
    setMessages((current) => [...current, { key, text, from }]);
  }

  async function sendText(raw: string) {
    const text = raw.trim();
    if (!text || sending || !visitor) return;

    const clientId = newId();
    addMessage(text, "user", `local:${clientId}`);
    setDraft("");
    setSending(true);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          message: text,
          channel: "web",
          clientId,
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        reply?: string;
        error?: string;
        contactId?: string;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);

      // The response carries the persisted messages, so the thread stays
      // correct even when Centrifugo is unreachable.
      const echoed = data.messages ?? [];
      for (const message of echoed) applyIncoming(message);

      if (!response.ok) {
        addMessage(
          data.error || "Sorry, something went wrong. Please try again.",
          "bot",
        );
      } else if (!data.reply && !echoed.some((message) => message.role !== "user")) {
        addMessage(
          "Sorry, something went wrong. Please try again.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      setSending(false);
    }
  }

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendText(draft);
  }

  async function runWorkflow(workflowId: string) {
    if (!visitor || sending) return;
    setSending(true);

    try {
      const response = await fetch("/api/chat/workflow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          workflowId,
          channel: "web",
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        contactId?: string;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);
      for (const message of data.messages ?? []) applyIncoming(message);

      if (!response.ok) {
        addMessage(
          data.error || "Could not start that workflow.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      setSending(false);
    }
  }

  const avatar = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={bot.avatarUrl || "/fusionbot-logo.svg"}
      alt=""
      className="h-full w-full object-cover"
    />
  );

  return (
    <div className="flex h-dvh w-full flex-col overflow-hidden bg-white">
      <header
        className="flex shrink-0 items-center gap-3 px-4 py-3 text-white"
        style={{ backgroundColor: accent }}
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white/20">
          {avatar}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold">{bot.name}</p>
          <p className="flex items-center gap-1.5 text-[11px] text-white/85">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
            Online
          </p>
        </div>
        {embed && (
          <button
            type="button"
            onClick={close}
            aria-label="Close chat"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M6 6l12 12M18 6 6 18"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            </svg>
          </button>
        )}
      </header>

      <div
        ref={listRef}
        className="flex-1 space-y-2.5 overflow-y-auto bg-zinc-50 px-4 py-4"
      >
        {messages.map((message) => (
          <div
            key={message.key}
            className={`max-w-[85%] break-words rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
              message.from === "bot"
                ? "rounded-bl-md border border-zinc-200 bg-white text-zinc-800"
                : "ml-auto whitespace-pre-wrap rounded-br-md text-white"
            }`}
            style={
              message.from === "user" ? { backgroundColor: accent } : undefined
            }
          >
            {message.from === "bot" ? (
              <RichMessage
                blocks={message.blocks}
                text={message.text}
                accent={accent}
                live={message.live}
                onSendReply={(text) => void sendText(text)}
                onRunWorkflow={(workflowId) => void runWorkflow(workflowId)}
              />
            ) : (
              message.text
            )}
          </div>
        ))}

        {sending && (
          <div className="flex w-16 items-center justify-center gap-1 rounded-2xl rounded-bl-md border border-zinc-200 bg-white px-3.5 py-3">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.2s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.1s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
          </div>
        )}
      </div>

      <form
        onSubmit={send}
        className="flex shrink-0 items-center gap-2 border-t border-zinc-200 bg-white p-2.5"
      >
        <input
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Type your message…"
          aria-label="Message"
          disabled={sending}
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-zinc-50"
        />
        <button
          type="submit"
          aria-label="Send message"
          disabled={sending || !draft.trim()}
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-60"
          style={{ backgroundColor: accent }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="m4 11.5 16-7-7 16-2.2-6.8L4 11.5Z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
          </svg>
        </button>
      </form>
    </div>
  );
}
