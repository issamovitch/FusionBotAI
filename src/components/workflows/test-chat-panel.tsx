"use client";

import { createPortal } from "react-dom";
import {
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { RichMessage } from "@/components/blocks/rich-message";
import {
  IconRefresh,
  IconSend,
  IconX,
} from "@/components/ui/icons";
import { aiModelLabel } from "@/lib/ai/models";
import {
  triggerLabel,
  whyHeadline,
  type TestMessage,
  type TestRunTrace,
  type TestTrace,
} from "@/lib/workflows/diagnostics";

const subscribe = () => () => {};

type Props = {
  botId: string;
  /** `floating` portals to <body>; `overlay` fills its positioned parent. */
  variant?: "overlay" | "floating";
  accent?: string;
  onClose?: () => void;
  /** Called with the trace of every turn so the canvas can highlight it. */
  onTrace?: (trace: TestTrace | null) => void;
};

function hasData(value: unknown): boolean {
  return value !== undefined && value !== null;
}

function JsonBlock({ label, value }: { label: string; value: unknown }) {
  if (!hasData(value)) return null;

  return (
    <details className="mt-1">
      <summary className="cursor-pointer select-none text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        {label}
      </summary>
      <pre className="mt-1 max-h-40 overflow-auto rounded bg-zinc-100 px-1.5 py-1 text-[10px] leading-4 text-zinc-700">
        {JSON.stringify(value, null, 2)}
      </pre>
    </details>
  );
}

function RunWhy({ run }: { run: TestRunTrace }) {
  const fields = Object.entries(run.extracted);

  return (
    <div className="space-y-1 border-t border-zinc-100 pt-1.5 first:border-0 first:pt-0">
      <p className="font-semibold text-zinc-800">{run.workflowName}</p>
      <p>
        <span className="text-zinc-400">Trigger: </span>
        {triggerLabel(run)}
      </p>
      {run.reason ? (
        <p>
          <span className="text-zinc-400">AI reason: </span>
          “{run.reason}”
        </p>
      ) : null}
      {fields.length > 0 ? (
        <p>
          <span className="text-zinc-400">Fields: </span>
          {fields.map(([key, value]) => `${key} = ${value}`).join(", ")}
        </p>
      ) : null}
      {run.missing.length > 0 ? (
        <p>
          <span className="text-zinc-400">Asked for: </span>
          {run.missing.join(", ")}
        </p>
      ) : null}
      {run.cancelled ? (
        <p className="text-amber-700">
          Cancelled{run.cancelReason ? `: ${run.cancelReason}` : ""}
        </p>
      ) : null}
      {run.status === "failed" ? (
        <p className="text-red-600">
          Run failed{run.endReason ? `: ${run.endReason}` : ""}
        </p>
      ) : null}
      {run.endReason === "goto" ? (
        <p className="text-zinc-500">Continued in another workflow.</p>
      ) : null}

      {run.steps.length > 0 ? (
        <ul className="space-y-1 pt-1">
          {run.steps.map((step, index) => (
            <li
              key={`${step.stepKey ?? "step"}-${index}`}
              className="rounded-md bg-zinc-50 px-1.5 py-1"
            >
              <span className="font-semibold text-zinc-700">
                {step.stepKey === "required_fields"
                  ? "Required fields"
                  : step.stepKey ?? "step"}
              </span>
              {step.stepType ? (
                <span className="text-zinc-400"> · {step.stepType}</span>
              ) : null}
              {step.error ? (
                <span className="mt-0.5 block text-[10px] text-red-600">
                  {step.error}
                </span>
              ) : null}
              <JsonBlock label="input" value={step.input} />
              <JsonBlock label="output" value={step.output} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function WhyDisclosure({ trace }: { trace: TestTrace }) {
  return (
    <details className="mt-1 rounded-lg border border-zinc-200 bg-white">
      <summary className="cursor-pointer select-none px-2 py-1 text-[11px] text-zinc-500 marker:text-zinc-300">
        <span className="font-semibold text-zinc-400">Why ·</span>{" "}
        {whyHeadline(trace)}
      </summary>
      <div className="space-y-2 border-t border-zinc-100 px-2 py-2 text-[11px] leading-4 text-zinc-600">
        {trace.runs.length === 0 ? (
          <p>No workflow ran. The AI answered normally.</p>
        ) : (
          trace.runs.map((run) => <RunWhy key={run.id} run={run} />)
        )}

        <p className="flex flex-wrap gap-x-2 border-t border-zinc-100 pt-1.5 text-[10px] text-zinc-500">
          <span>
            Model:{" "}
            {aiModelLabel(trace.model) ?? trace.model ?? "not used"}
          </span>
          <span>
            Tokens: {trace.tokensIn} in / {trace.tokensOut} out
          </span>
        </p>
      </div>
    </details>
  );
}

export function TestChatPanel({
  botId,
  variant = "overlay",
  accent = "#6366f1",
  onClose,
  onTrace,
}: Props) {
  const mounted = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

  const [messages, setMessages] = useState<TestMessage[]>([]);
  const [traces, setTraces] = useState<Record<string, TestTrace>>({});
  const [draft, setDraft] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const traceRef = useRef(onTrace);

  useEffect(() => {
    traceRef.current = onTrace;
  }, [onTrace]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      setLoading(true);
      setError(null);
      traceRef.current?.(null);

      try {
        const response = await fetch(`/api/chatbots/${botId}/test-chat`, {
          cache: "no-store",
        });
        const data = (await response.json().catch(() => ({}))) as {
          messages?: TestMessage[];
          error?: string;
        };
        if (cancelled) return;
        if (!response.ok) {
          throw new Error(data.error || "Could not load the test conversation.");
        }
        setMessages(data.messages ?? []);
      } catch (loadError) {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load the test conversation.",
          );
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [botId]);

  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    list.scrollTop = list.scrollHeight;
  }, [messages, sending]);

  async function reset() {
    if (resetting) return;
    setResetting(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/test-chat`, {
        method: "DELETE",
      });
      if (!response.ok) throw new Error("Could not reset the test conversation.");
      setMessages([]);
      setTraces({});
      setDraft("");
      traceRef.current?.(null);
    } catch (resetError) {
      setError(
        resetError instanceof Error
          ? resetError.message
          : "Could not reset the test conversation.",
      );
    } finally {
      setResetting(false);
    }
  }

  /** Records the "Why" trace for every assistant message of one turn. */
  function attachTrace(incoming: TestMessage[], trace?: TestTrace) {
    if (!trace) return;
    const value = trace;
    setTraces((current) => {
      const next = { ...current };
      for (const entry of incoming) {
        if (entry.role === "assistant") next[entry.id] = value;
      }
      return next;
    });
    traceRef.current?.(value);
  }

  async function postTurn(body: { message: string } | { workflowId: string }) {
    const response = await fetch(`/api/chatbots/${botId}/test-chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = (await response.json().catch(() => ({}))) as {
      messages?: TestMessage[];
      trace?: TestTrace;
      error?: string;
    };

    if (!response.ok || !data.messages) {
      throw new Error(
        data.error || `The test message failed (HTTP ${response.status}).`,
      );
    }

    return { messages: data.messages, trace: data.trace };
  }

  async function send(text: string) {
    const message = text.trim();
    if (!message || sending) return;

    setError(null);

    const localId = `local-${Date.now()}`;
    setMessages((current) => [
      ...current,
      {
        id: localId,
        role: "user",
        content: message,
        blocks: [],
        createdAt: new Date().toISOString(),
      },
    ]);
    setDraft("");
    setSending(true);

    try {
      const reply = await postTurn({ message });
      const incoming = reply.messages;

      setMessages((current) => [
        ...current.filter((entry) => entry.id !== localId),
        ...incoming,
      ]);
      attachTrace(incoming, reply.trace);
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "The test message failed.",
      );
    } finally {
      setSending(false);
    }
  }

  /** A "go to workflow" button in a test reply starts the flow directly. */
  async function startWorkflow(workflowId: string) {
    if (sending) return;
    setError(null);

    setSending(true);
    try {
      const reply = await postTurn({ workflowId });
      setMessages((current) => [...current, ...reply.messages]);
      attachTrace(reply.messages, reply.trace);
    } catch (sendError) {
      setError(
        sendError instanceof Error
          ? sendError.message
          : "The workflow could not be started.",
      );
    } finally {
      setSending(false);
    }
  }

  const shell = (
    <div className="flex h-full flex-col overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-xl">
      <div className="border-b border-zinc-200 px-3 py-2">
        <div className="flex items-center gap-2">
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

        <p className="mt-1.5 text-[10px] leading-3 text-zinc-400">
          Runs the saved flow, exactly like a visitor. Save your changes first
          to test them.
        </p>
      </div>

      <div
        ref={listRef}
        className="flex-1 space-y-3 overflow-y-auto bg-zinc-50/60 px-3 py-3"
      >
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
              Workflows, keywords and AI routing run exactly as they do for a
              visitor. Nothing here counts toward usage or alerts.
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
                  {message.blocks.length > 0 ? (
                    <RichMessage
                      blocks={message.blocks}
                      text={message.content}
                      accent={accent}
                      onSendReply={(text) => void send(text)}
                      onRunWorkflow={(workflowId) =>
                        void startWorkflow(workflowId)
                      }
                    />
                  ) : (
                    <p className="whitespace-pre-wrap text-xs leading-5 text-zinc-800">
                      {message.content}
                    </p>
                  )}
                </div>
                {traces[message.id] ? (
                  <WhyDisclosure trace={traces[message.id]} />
                ) : null}
              </div>
            ),
          )
        )}

        {sending ? (
          <div className="max-w-[92%] rounded-2xl rounded-bl-md border border-zinc-200 bg-white px-3 py-2 shadow-sm">
            <span className="inline-flex items-center gap-1 py-1">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
            </span>
          </div>
        ) : null}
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
          placeholder={
            sending ? "Waiting for the bot…" : "Write a test message…"
          }
          disabled={sending || loading}
          className="max-h-28 min-h-[36px] flex-1 resize-none rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 disabled:bg-zinc-50"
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

  if (variant === "floating") {
    if (!mounted) return null;
    return createPortal(
      <div className="fixed bottom-4 right-4 z-50 h-[min(620px,calc(100vh-2rem))] w-[370px] max-w-[calc(100vw-2rem)]">
        {shell}
      </div>,
      document.body,
    );
  }

  return <div className="h-full w-full">{shell}</div>;
}
