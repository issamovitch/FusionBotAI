"use client";

import { useEffect, useRef, useState } from "react";

import { FlowMessage } from "@/components/flows/flow-message";
import {
  IconRefresh,
  IconSend,
  IconWarning,
  IconX,
} from "@/components/ui/icons";
import { DEFAULT_FLOW_MESSAGE_DELAY_MS } from "@/lib/flows/delays";
import type {
  MessagePayload,
  PayloadButton,
} from "@/lib/flows/message-payload";
import { useStickToBottom } from "@/lib/use-stick-to-bottom";

type TestMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  payload: MessagePayload | null;
  createdAt: string;
  delayBeforeMs?: number;
  tokensIn?: number;
  tokensOut?: number;
  model?: string | null;
};

type EngineTrace = {
  flowId: string;
  flowName: string;
  steps: Array<{ key: string; type: string }>;
  error?: string;
};

type TestTrace = {
  trigger?: "conversation_start" | "ai" | "button";
  flowName?: string;
  reason?: string;
  parameters?: Array<{
    key: string;
    name: string;
    type: string;
    value: string;
  }>;
  missing?: string[];
  flows: EngineTrace[];
  chainLimitReached: boolean;
  aiAsked?: boolean;
  aiNodeCalls?: number;
  error?: string;
  model?: string;
  tokensIn: number;
  tokensOut: number;
};

const TRIGGER_LABELS: Record<string, string> = {
  conversation_start: "Conversation start",
  ai: "AI trigger",
  button: "Button click",
};

let localMessageCounter = 0;
function localMessageId(): string {
  localMessageCounter += 1;
  return `local-${localMessageCounter}`;
}

function Why({ trace }: { trace: TestTrace }) {
  const parameters = trace.parameters ?? [];
  const flows = trace.flows ?? [];

  return (
    <details className="mt-1 rounded-lg border border-zinc-200 bg-white">
      <summary className="cursor-pointer select-none px-2 py-1 text-[11px] text-zinc-500 marker:text-zinc-300">
        <span className="font-semibold text-zinc-400">Why ·</span>{" "}
        {trace.trigger
          ? `${TRIGGER_LABELS[trace.trigger] ?? trace.trigger}${
              trace.flowName ? ` → ${trace.flowName}` : ""
            }`
          : "No flow ran"}
      </summary>

      <div className="space-y-2 border-t border-zinc-100 px-2 py-2 text-[11px] leading-4 text-zinc-600">
        {trace.reason ? (
          <p>
            <span className="text-zinc-400">AI reason: </span>“{trace.reason}”
          </p>
        ) : null}

        {parameters.length > 0 ? (
          <p>
            <span className="text-zinc-400">Parameters: </span>
            {parameters
              .map((parameter) => `${parameter.name} = ${parameter.value}`)
              .join(", ")}
          </p>
        ) : null}

        {trace.missing?.length ? (
          <p className="text-amber-700">
            Asked the visitor for: {trace.missing.join(", ")}
          </p>
        ) : null}

        {flows.length > 0 ? (
          <ul className="space-y-1">
            {flows.map((flow, index) => (
              <li
                key={`${flow.flowId}-${index}`}
                className="rounded-md bg-zinc-50 px-1.5 py-1"
              >
                <p className="font-semibold text-zinc-700">{flow.flowName}</p>
                <p className="text-[10px] text-zinc-500">
                  {flow.steps.length === 0
                    ? "No steps ran"
                    : flow.steps
                        .map((step) => `${step.type} (${step.key})`)
                        .join(" → ")}
                </p>
                {flow.error ? (
                  <p className="mt-0.5 text-[10px] text-red-600">
                    {flow.error}
                  </p>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}

        {trace.chainLimitReached ? (
          <p className="flex items-center gap-1 text-amber-700">
            <IconWarning /> Flow chain limit (5) reached; stopped safely.
          </p>
        ) : null}

        {trace.error ? (
          <p className="text-red-600">{trace.error}</p>
        ) : null}

        <p className="flex flex-wrap gap-x-2 border-t border-zinc-100 pt-1.5 text-[10px] text-zinc-500">
          <span>Model: {trace.model || "not used"}</span>
          <span>
            Tokens: {trace.tokensIn} in / {trace.tokensOut} out
          </span>
          {trace.aiAsked ? <span>AI asked for details</span> : null}
          {trace.aiNodeCalls
            ? <span>{trace.aiNodeCalls} AI step(s)</span>
            : null}
        </p>
      </div>
    </details>
  );
}

export function TestChatPanel({
  botId,
  accent = "#6366f1",
  onClose,
  beforeTurn,
}: {
  botId: string;
  accent?: string;
  onClose?: () => void;
  /** Flushes pending draft edits before running a test turn. */
  beforeTurn?: () => Promise<boolean>;
}) {
  const [messages, setMessages] = useState<TestMessage[]>([]);
  const [traces, setTraces] = useState<Record<string, TestTrace>>({});
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [typing, setTyping] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  /** Focus the composer again once the in-flight turn releases it. */
  const refocusRef = useRef(false);

  useEffect(() => {
    let cancelled = false;

    fetch(`/api/chatbots/${botId}/test-chat`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          messages?: TestMessage[];
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          throw new Error(data.error || "Could not load the test chat.");
        }
        setMessages(data.messages ?? []);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load the test chat.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [botId]);

  useStickToBottom(listRef, contentRef);

  useEffect(() => {
    if (sending || !refocusRef.current) return;
    refocusRef.current = false;
    inputRef.current?.focus();
  }, [sending]);

  function attachTrace(incoming: TestMessage[], trace: TestTrace | undefined) {
    if (!trace) return;
    setTraces((current) => {
      const next = { ...current };
      for (const entry of incoming) {
        if (entry.role === "assistant") next[entry.id] = trace;
      }
      return next;
    });
  }

  async function postTurn(body: Record<string, unknown>) {
    if (beforeTurn && !(await beforeTurn())) {
      throw new Error("Could not save the draft before testing.");
    }
    const response = await fetch(`/api/chatbots/${botId}/test-chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as {
      messages?: TestMessage[];
      trace?: TestTrace;
      url?: string;
      error?: string;
    };
    if (!response.ok || !data.messages) {
      throw new Error(data.error || "The test turn failed.");
    }
    return data;
  }

  function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  async function revealTurn(incoming: TestMessage[]) {
    setTyping(false);
    for (const message of incoming) {
      const delay =
        message.role === "assistant"
          ? Math.max(0, message.delayBeforeMs ?? 0)
          : 0;
      if (delay > 0) {
        const showTyping = delay > DEFAULT_FLOW_MESSAGE_DELAY_MS;
        if (showTyping) setTyping(true);
        await sleep(delay);
        if (showTyping) setTyping(false);
      }
      setMessages((current) =>
        current.some((entry) => entry.id === message.id)
          ? current
          : [...current, message],
      );
    }
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending || loading) return;

    setError(null);
    const localId = localMessageId();
    setMessages((current) => [
      ...current,
      {
        id: localId,
        role: "user",
        content: message,
        payload: null,
        createdAt: new Date().toISOString(),
      },
    ]);
    setDraft("");
    refocusRef.current = true;
    setSending(true);
    setTyping(true);

    try {
      const data = await postTurn({ message });
      const incoming = data.messages ?? [];
      // Replace the optimistic bubble with the persisted turn, revealed in
      // order (typing delays only apply to this fresh response).
      setMessages((current) =>
        current.filter((entry) => entry.id !== localId),
      );
      await revealTurn(incoming);
      attachTrace(incoming, data.trace);
    } catch (sendError) {
      setError(
        sendError instanceof Error ? sendError.message : "The test failed.",
      );
    } finally {
      setSending(false);
      setTyping(false);
    }
  }

  async function click(button: PayloadButton) {
    if (sending) return;
    setError(null);
    setSending(true);
    setTyping(true);

    try {
      const data = await postTurn({
        click: {
          label: button.label,
          action: button.action,
          ...(button.save ? { save: button.save } : {}),
        },
      });
      const incoming = data.messages ?? [];
      await revealTurn(incoming);
      attachTrace(incoming, data.trace);
      if (data.url) {
        window.open(data.url, "_blank", "noopener,noreferrer");
      }
    } catch (clickError) {
      setError(
        clickError instanceof Error ? clickError.message : "The click failed.",
      );
    } finally {
      setSending(false);
      setTyping(false);
    }
  }

  async function reset() {
    if (resetting || sending) return;
    setResetting(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/test-chat`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Could not reset the test chat.");
      setMessages([]);
      setTraces({});
      setDraft("");
    } catch (resetError) {
      setError(
        resetError instanceof Error
          ? resetError.message
          : "Could not reset the test chat.",
      );
    } finally {
      setResetting(false);
    }
  }

  return (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
      <div className="flex items-center gap-2 border-b border-zinc-200 px-3 py-2">
        <p className="text-xs font-bold text-zinc-900">Test chat</p>
        <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide text-amber-700">
          Test
        </span>
        <div className="ml-auto flex items-center gap-1">
          <button
            type="button"
            onClick={() => void reset()}
            disabled={resetting || sending}
            title="Start a fresh test conversation"
            className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-zinc-500 transition hover:bg-zinc-100 disabled:opacity-50"
          >
            <IconRefresh />
            {resetting ? "Resetting…" : "Reset"}
          </button>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              title="Close the test chat"
              className="inline-flex items-center justify-center rounded-md p-1 text-zinc-500 transition hover:bg-zinc-100"
            >
              <IconX />
            </button>
          ) : null}
        </div>
      </div>

      <p className="border-b border-zinc-100 px-3 py-1.5 text-[10px] leading-3 text-zinc-400">
        Runs the saved flows and AI of this chatbot on a hidden test contact.
        Nothing counts toward usage or alerts.
      </p>

      <div
        ref={listRef}
        className="scroll-auto flex-1 overflow-y-auto bg-zinc-50/60 px-3 py-3 [overflow-anchor:none]"
      >
        <div ref={contentRef} className="space-y-3">
        {loading ? (
          <p className="py-8 text-center text-xs text-zinc-500">
            Loading the test conversation…
          </p>
        ) : messages.length === 0 ? (
          <div className="rounded-xl border border-dashed border-zinc-300 bg-white px-3 py-6 text-center">
            <p className="text-xs font-semibold text-zinc-700">
              Send a message to test this bot
            </p>
            <p className="mx-auto mt-1 max-w-[240px] text-[11px] leading-4 text-zinc-500">
              Triggers, parameters, flows and AI answers run exactly as they do
              for a visitor.
            </p>
          </div>
        ) : (
          messages.map((message) =>
            message.role === "user" ? (
              <div key={message.id} className="flex justify-end">
                <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand-600 px-3 py-2 text-xs leading-5 text-white">
                  {message.content}
                </div>
              </div>
            ) : (
              <div key={message.id} className="max-w-[92%] space-y-0.5">
                <div className="rounded-2xl rounded-bl-md border border-zinc-200 bg-white px-3 py-2 shadow-sm">
                  <FlowMessage
                    text={message.content}
                    payload={message.payload}
                    accent={accent}
                    onAction={(button) => void click(button)}
                  />
                </div>
                {traces[message.id] ? (
                  <Why trace={traces[message.id]} />
                ) : null}
              </div>
            ),
          )
        )}

        {typing ? (
          <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-zinc-200 bg-white px-3 py-2 shadow-sm">
            <span className="inline-flex items-center gap-1 py-1">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
            </span>
          </div>
        ) : null}
        </div>
      </div>

      {error ? (
        <p
          role="alert"
          className="border-t border-red-200 bg-red-50 px-3 py-2 text-[11px] leading-4 text-red-700"
        >
          {error}
        </p>
      ) : null}

      <form
        className="flex items-end gap-1.5 border-t border-zinc-200 bg-white p-2"
        onSubmit={(event) => {
          event.preventDefault();
          void send(draft);
        }}
      >
        <textarea
          ref={inputRef}
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void send(draft);
            }
          }}
          rows={1}
          maxLength={4000}
          placeholder={sending ? "Waiting for the bot…" : "Write a test message…"}
          className="max-h-28 min-h-[36px] flex-1 resize-none rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
        />
        <button
          type="submit"
          disabled={!draft.trim() || sending || loading}
          title="Send the test message"
          className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-600 text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <IconSend />
        </button>
      </form>
    </div>
  );
}
