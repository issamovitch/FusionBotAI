"use client";

import { useEffect, useRef, useState } from "react";

import { FlowMessage } from "@/components/flows/flow-message";
import { IconTrash } from "@/components/ui/icons";
import { DEFAULT_FLOW_MESSAGE_DELAY_MS } from "@/lib/flows/delays";
import type {
  MessagePayload,
  PayloadButton,
} from "@/lib/flows/message-payload";
import type { RealtimeMessage } from "@/lib/realtime/types";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { useStickToBottom } from "@/lib/use-stick-to-bottom";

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
  payload?: MessagePayload | null;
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
  const [typing, setTyping] = useState(false);
  // The visitor id lives in localStorage, so resolve it on the client only.
  const [visitor] = useState<string | null>(() =>
    visitorId ?? (typeof window === "undefined" ? null : localVisitorId()),
  );
  const [contactId, setContactId] = useState<string | null>(null);
  const [handedOff, setHandedOff] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  /** Focus the composer again once the in-flight turn releases it. */
  const refocusRef = useRef(false);
  /** A POST turn owns the reveal order until all its messages are shown. */
  const turnActiveRef = useRef(false);
  const realtimeBufferRef = useRef<RealtimeMessage[]>([]);

  const accent = bot.color || "#6366f1";

  useStickToBottom(listRef, contentRef);

  useEffect(() => {
    if (sending || !refocusRef.current) return;
    refocusRef.current = false;
    inputRef.current?.focus();
  }, [sending]);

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
                handoff?: boolean;
                messages?: {
                  id: string;
                  role: string;
                  content: string;
                  payload?: MessagePayload | null;
                }[];
              }
            | null,
        ) => {
          if (cancelled) return;
          setContactId(data?.contactId ?? null);
          setHandedOff(Boolean(data?.handoff));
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
              payload: message.payload ?? null,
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
        payload: message.payload ?? null,
      };

      if (index === -1) return [...current, next];

      // Same id means an update (e.g. a duplicate echo), not a new bubble:
      // replace it in place.
      const copy = current.slice();
      copy[index] = next;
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
      if (event.type === "handoff") {
        if (!contactId || event.contactId === contactId) {
          setHandedOff(Boolean(event.active));
        }
        return;
      }
      if (event.type !== "message") return;
      if (contactId && event.contactId !== contactId) return;
      // While a POST response is revealing its messages, keep live echoes
      // behind the reveal so the thread never jumps ahead.
      if (turnActiveRef.current) {
        realtimeBufferRef.current.push(event.message);
        return;
      }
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

  function beginTurn() {
    turnActiveRef.current = true;
    realtimeBufferRef.current = [];
    setSending(true);
    setTyping(true);
  }

  function endTurn() {
    const buffered = realtimeBufferRef.current;
    realtimeBufferRef.current = [];
    for (const message of buffered) applyIncoming(message);
    turnActiveRef.current = false;
    setSending(false);
    setTyping(false);
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  /** Adds the turn's messages in order, pausing with a typing indicator. */
  async function revealTurn(turnMessages: RealtimeMessage[]) {
    setTyping(false);
    for (const message of turnMessages) {
      const delay =
        message.role === "user"
          ? 0
          : Math.max(0, message.delayBeforeMs ?? 0);
      if (delay > 0) {
        // Only explicit Typing delay nodes show the typing indicator; the
        // default 0.2s stagger just spaces consecutive messages out.
        const showTyping = delay > DEFAULT_FLOW_MESSAGE_DELAY_MS;
        if (showTyping) setTyping(true);
        await sleep(delay);
        if (showTyping) setTyping(false);
      }
      applyIncoming(message);
    }
  }

  /** Resets the thread on this device and in the database to the welcome message. */
  async function deleteConversation() {
    if (!visitor || deleting) return;
    setMenuOpen(false);
    setDeleting(true);
    try {
      const response = await fetch("/api/chat", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          channel: "web",
        }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(data.error || "Could not delete the conversation.");
      }
      setMessages([
        { key: "welcome", text: bot.welcomeMessage, from: "bot" },
      ]);
      setDraft("");
      setTyping(false);
    } catch {
      addMessage(
        "I couldn't delete the conversation. Please try again.",
        "bot",
      );
    } finally {
      setDeleting(false);
    }
  }

  async function sendText(raw: string) {
    const text = raw.trim();
    if (!text || sending || !visitor) return;

    const clientId = newId();
    addMessage(text, "user", `local:${clientId}`);
    setDraft("");
    refocusRef.current = true;
    beginTurn();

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
        handoff?: boolean;
        silent?: boolean;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);
      if (data.handoff) setHandedOff(true);

      // The response carries the persisted messages, so the thread stays
      // correct even when Centrifugo is unreachable. Delays are only applied
      // here: history loads without them.
      const echoed = data.messages ?? [];
      await revealTurn(echoed);

      if (data.handoff) {
        // A human now owns this conversation; no bot reply is expected.
      } else if (!response.ok) {
        addMessage(
          data.error || "Sorry, something went wrong. Please try again.",
          "bot",
        );
      } else if (
        !data.reply &&
        !data.silent &&
        !echoed.some((message) => message.role !== "user")
      ) {
        addMessage(
          "Sorry, something went wrong. Please try again.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      endTurn();
    }
  }

  function send(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void sendText(draft);
  }

  async function runButton(button: PayloadButton) {
    if (!visitor || sending || handedOff) return;
    beginTurn();

    try {
      const response = await fetch("/api/chat/click", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          botId: publicId,
          visitorId: visitor,
          channel: "web",
          label: button.label,
          action: button.action,
          ...(button.save ? { save: button.save } : {}),
        }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
        contactId?: string;
        handoff?: boolean;
        silent?: boolean;
        messages?: RealtimeMessage[];
      };

      if (data.contactId) setContactId(data.contactId);
      if (data.handoff) setHandedOff(true);
      await revealTurn(data.messages ?? []);

      if (data.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }

      if (!response.ok && !data.handoff) {
        addMessage(
          data.error || "That action is not available right now.",
          "bot",
        );
      }
    } catch {
      addMessage("I can't reach the server right now. Please try again.", "bot");
    } finally {
      endTurn();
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
        className="relative flex shrink-0 items-center gap-3 px-4 py-3 text-white"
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
        <div className="relative flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Menu"
            aria-expanded={menuOpen}
            disabled={deleting}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-white transition hover:bg-white/15 disabled:opacity-50"
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="1.9"
                strokeLinecap="round"
              />
            </svg>
          </button>

          {menuOpen ? (
            <>
              <button
                type="button"
                aria-label="Close menu"
                tabIndex={-1}
                onClick={() => setMenuOpen(false)}
                className="fixed inset-0 z-20 cursor-default"
              />
              <div className="absolute right-0 top-full z-30 mt-1 w-48 overflow-hidden rounded-xl border border-zinc-200 bg-white py-1 text-zinc-700 shadow-lg">
                <button
                  type="button"
                  onClick={() => void deleteConversation()}
                  disabled={deleting}
                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-xs font-medium text-red-600 transition hover:bg-red-50 disabled:opacity-50"
                >
                  <IconTrash />
                  {deleting ? "Deleting…" : "Delete conversation"}
                </button>
              </div>
            </>
          ) : null}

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
        </div>
      </header>

      <div
        ref={listRef}
        className="scroll-auto flex-1 overflow-y-auto bg-zinc-50 px-4 py-4 [overflow-anchor:none]"
      >
        <div ref={contentRef} className="space-y-2.5">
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
            <div className="whitespace-pre-wrap">
              {message.from === "bot" ? (
                <FlowMessage
                  text={message.text}
                  payload={message.payload}
                  accent={accent}
                  onAction={(button) => void runButton(button)}
                />
              ) : (
                message.text
              )}
            </div>
          </div>
        ))}

        {typing && (
          <div className="flex w-16 items-center justify-center gap-1 rounded-2xl rounded-bl-md border border-zinc-200 bg-white px-3.5 py-3">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.2s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.1s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
          </div>
        )}
        </div>
      </div>

      {handedOff ? (
        <p className="flex items-center gap-1.5 border-t border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-800">
          <span className="font-semibold">A team member will reply here.</span>
          <span className="text-amber-700">
            Your messages are still delivered.
          </span>
        </p>
      ) : null}

      <form
        onSubmit={send}
        className="flex shrink-0 items-center gap-2 border-t border-zinc-200 bg-white p-2.5"
      >
        <input
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          placeholder="Type your message…"
          aria-label="Message"
          className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2.5 text-sm text-zinc-900 outline-none placeholder:text-zinc-400 focus:outline-none focus:ring-0"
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
