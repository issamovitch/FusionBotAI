"use client";

import { useEffect, useState, type FormEvent } from "react";

import { IconPlus, IconRefresh } from "@/components/ui/icons";

export type BotStatus = "queued" | "crawling" | "ready" | "failed";

export type BotSummary = {
  id: string;
  name: string;
  sourceUrl: string | null;
  status: BotStatus;
  lastError: string | null;
  pagesCrawled: number;
  chunksCount: number;
};

const STATUS_STYLES: Record<
  BotStatus,
  { label: string; badge: string; dot: string }
> = {
  queued: {
    label: "Queued",
    badge: "bg-amber-50 text-amber-700 ring-amber-200",
    dot: "bg-amber-500",
  },
  crawling: {
    label: "Crawling",
    badge: "bg-sky-50 text-sky-700 ring-sky-200",
    dot: "bg-sky-500 animate-pulse",
  },
  ready: {
    label: "Ready",
    badge: "bg-emerald-50 text-emerald-700 ring-emerald-200",
    dot: "bg-emerald-500",
  },
  failed: {
    label: "Failed",
    badge: "bg-red-50 text-red-700 ring-red-200",
    dot: "bg-red-500",
  },
};

const inputClass =
  "w-full rounded-lg border border-zinc-300 bg-white px-3.5 py-2.5 text-[15px] text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15";

function isRunning(status: BotStatus): boolean {
  return status === "queued" || status === "crawling";
}

function statusDetail(bot: BotSummary): string {
  switch (bot.status) {
    case "queued":
      return "Waiting to crawl…";
    case "crawling":
      return bot.pagesCrawled > 0
        ? `Crawling · ${bot.pagesCrawled} page${
            bot.pagesCrawled === 1 ? "" : "s"
          } read`
        : "Crawling the website…";
    case "ready":
      return `${bot.pagesCrawled} page${
        bot.pagesCrawled === 1 ? "" : "s"
      } · ${bot.chunksCount} chunk${bot.chunksCount === 1 ? "" : "s"} indexed`;
    case "failed":
      return "Training failed. Check the URL, then retrain.";
  }
}

type Props = {
  initialBots: BotSummary[];
  botLimit: number | null;
  planName: string | null;
};

export function BotManager({ initialBots, botLimit, planName }: Props) {
  const [bots, setBots] = useState<BotSummary[]>(initialBots);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [retrainingId, setRetrainingId] = useState<string | null>(null);

  const running = bots.some((bot) => isRunning(bot.status));

  // Poll only while a crawl is in flight, then stop.
  useEffect(() => {
    if (!running) return;

    let cancelled = false;
    const timer = window.setInterval(async () => {
      try {
        const response = await fetch(`/api/bots`, {
          cache: "no-store",
        });
        if (!response.ok) return;
        const data = (await response.json()) as { bots?: BotSummary[] };
        if (!cancelled && Array.isArray(data.bots)) setBots(data.bots);
      } catch {
        // Transient network errors are fine; the next tick retries.
      }
    }, 3_000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [running]);

  const limitReached = botLimit !== null && bots.length >= botLimit;

  async function onCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    setCreating(true);

    try {
      const response = await fetch(`/api/bots`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, url }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
        bot?: BotSummary;
      };

      if (!response.ok || !data.bot) {
        setError(data.error || "Could not create the bot.");
        return;
      }

      setBots((current) => [...current, data.bot as BotSummary]);
      setNotice(
        `"${data.bot.name}" is crawling. This can take a minute; progress updates automatically.`,
      );
      setName("");
      setUrl("");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  async function onRetrain(id: string) {
    setError(null);
    setNotice(null);
    setRetrainingId(id);

    try {
      const response = await fetch(`/api/bots/${id}/retrain`, {
        method: "POST",
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };

      if (!response.ok) {
        setError(data.error || "Could not queue a retrain.");
        return;
      }

      setBots((current) =>
        current.map((bot) =>
          bot.id === id ? { ...bot, status: "crawling", lastError: null } : bot,
        ),
      );
      setNotice("Retrain started. The current index stays live until it finishes.");
    } catch {
      setError("Network error. Please try again.");
    } finally {
      setRetrainingId(null);
    }
  }

  return (
    <section className="rounded-2xl border border-zinc-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-zinc-900">Chatbots</h2>
          <p className="mt-1 text-sm text-zinc-500">
            Created from a website. We crawl up to 30 pages, split the text and
            store embeddings.
          </p>
        </div>
        <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 text-xs font-medium text-zinc-600">
          {botLimit === null
            ? `${bots.length} bot${bots.length === 1 ? "" : "s"} · unlimited`
            : `${bots.length} of ${botLimit} bot${botLimit === 1 ? "" : "s"}${
                planName ? ` on ${planName}` : ""
              }`}
        </span>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3.5 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}
      {notice && (
        <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-sm text-emerald-700">
          {notice}
        </div>
      )}

      {bots.length === 0 ? (
        <p className="mt-5 rounded-xl border border-dashed border-zinc-300 bg-zinc-50 px-4 py-6 text-center text-sm text-zinc-500">
          No bots yet. Create the first one from a website below.
        </p>
      ) : (
        <ul className="mt-5 divide-y divide-zinc-100 border-t border-zinc-100">
          {bots.map((bot) => {
            const style = STATUS_STYLES[bot.status];
            return (
              <li key={bot.id} className="py-4 first:pt-4 last:pb-0">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-zinc-900">
                        {bot.name}
                      </p>
                      <span
                        className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide ring-1 ${style.badge}`}
                      >
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${style.dot}`}
                        />
                        {style.label}
                      </span>
                    </div>

                    {bot.sourceUrl && (
                      <a
                        href={bot.sourceUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="mt-1 block truncate text-xs text-brand-600 underline underline-offset-2 hover:text-brand-700"
                      >
                        {bot.sourceUrl}
                      </a>
                    )}
                    <p className="mt-1 text-xs text-zinc-500">
                      {statusDetail(bot)}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRetrain(bot.id)}
                    disabled={isRunning(bot.status) || retrainingId === bot.id}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs font-semibold text-zinc-700 transition hover:bg-zinc-50 disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    <IconRefresh />
                    {retrainingId === bot.id ? "Queuing…" : "Retrain"}
                  </button>
                </div>

                {bot.status === "failed" && bot.lastError && (
                  <p className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700 ring-1 ring-red-200">
                    {bot.lastError}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form
        onSubmit={onCreate}
        className="mt-6 space-y-4 border-t border-zinc-100 pt-5"
      >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bot-name"
                className="mb-1.5 block text-sm font-medium text-zinc-700"
              >
                Bot name
              </label>
              <input
                id="bot-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={80}
                placeholder="Riverside Dental assistant"
                className={inputClass}
              />
            </div>

            <div>
              <label
                htmlFor="bot-url"
                className="mb-1.5 block text-sm font-medium text-zinc-700"
              >
                Website URL
              </label>
              <input
                id="bot-url"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                required
                placeholder="https://riversidedental.com"
                className={inputClass}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              disabled={creating || limitReached}
              className="inline-flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-brand-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              <IconPlus />
              {creating ? "Creating…" : "Create bot"}
            </button>
            <p className="text-xs text-zinc-500">
              {limitReached
                ? "Bot limit reached for your plan."
                : "Crawls the same website only. Local and private URLs are blocked."}
            </p>
          </div>
        </form>

      <p className="mt-5 text-xs text-zinc-500">
        Crawling runs on the server. You can leave this page; it keeps going.
      </p>
    </section>
  );
}
