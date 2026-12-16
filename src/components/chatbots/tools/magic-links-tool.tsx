"use client";

import { useEffect, useState } from "react";

import {
  deleteButtonClass,
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { toastSuccess } from "@/lib/toast";
import { useOrigin } from "@/lib/use-origin";

type MagicLink = {
  id: string;
  targetUrl: string;
  token: string;
  createdAt: string;
  lastOpenedAt: string | null;
};

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.setAttribute("readonly", "");
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const copied = document.execCommand("copy");
      area.remove();
      return copied;
    } catch {
      return false;
    }
  }
}

function formatDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString();
}

export function MagicLinksTool({ botId }: { botId: string }) {
  const origin = useOrigin();
  const [links, setLinks] = useState<MagicLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [url, setUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/chatbots/${botId}/tools/magic-links`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          links?: MagicLink[];
          error?: string;
        };
        if (!response.ok) {
          throw new Error(data.error || "Could not load magic links.");
        }
        return data.links ?? [];
      })
      .then((rows) => {
        if (!cancelled) setLinks(rows);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(
            loadError instanceof Error
              ? loadError.message
              : "Could not load magic links.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId]);

  async function createLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (creating) return;
    setError(null);

    const value = url.trim();
    let valid = false;
    try {
      const parsed = new URL(value);
      valid =
        (parsed.protocol === "http:" || parsed.protocol === "https:") &&
        !parsed.username &&
        !parsed.password;
    } catch {
      valid = false;
    }
    if (!valid) {
      setError("Enter a full website URL starting with http:// or https://.");
      return;
    }

    setCreating(true);
    try {
      const response = await fetch(`/api/chatbots/${botId}/tools/magic-links`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: value }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        link?: MagicLink;
        error?: string;
      };
      if (!response.ok || !data.link) {
        throw new Error(data.error || "Could not create the magic link.");
      }
      setLinks((current) => [data.link as MagicLink, ...current]);
      setUrl("");
      toastSuccess("Magic link created.");
    } catch (createError) {
      setError(
        createError instanceof Error
          ? createError.message
          : "Could not create the magic link.",
      );
    } finally {
      setCreating(false);
    }
  }

  async function deleteLink(id: string) {
    if (deletingId) return;
    setDeletingId(id);
    setError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/tools/magic-links/${id}`,
        { method: "DELETE" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not delete the link.");
      }
      setLinks((current) => current.filter((link) => link.id !== id));
      toastSuccess("Magic link deleted.");
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete the link.",
      );
    } finally {
      setDeletingId(null);
    }
  }

  async function copyLink(link: MagicLink) {
    const demoUrl = `${origin}/demo/${link.token}`;
    const copied = await copyText(demoUrl);
    if (!copied) {
      setError("Could not copy the link. Copy it manually from below.");
      return;
    }
    setCopiedId(link.id);
    toastSuccess("Magic link copied.");
    window.setTimeout(() => {
      setCopiedId((current) => (current === link.id ? null : current));
    }, 2000);
  }

  return (
    <div className="space-y-5">
      <form onSubmit={createLink} className="space-y-3">
        <div>
          <label htmlFor="magic-link-url" className={labelClass}>
            Website URL
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="magic-link-url"
              type="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value);
                setError(null);
              }}
              placeholder="https://example.com"
              className={inputClass}
              disabled={creating}
            />
            <button
              type="submit"
              disabled={creating || !url.trim()}
              className={`${primaryButtonClass} shrink-0`}
            >
              {creating ? "Generating…" : "Generate link"}
            </button>
          </div>
          <p className="mt-1.5 text-xs text-zinc-500">
            Opens the website full-screen with this chatbot&apos;s widget on top.
            The link is signed for this chatbot, so it can&apos;t be edited to
            show another bot.
          </p>
        </div>
      </form>

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-zinc-800">
            Generated links
          </h3>
          {!loading && links.length > 0 ? (
            <span className="text-xs text-zinc-400">
              {links.length} link{links.length === 1 ? "" : "s"}
            </span>
          ) : null}
        </div>

        {loading ? (
          <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500">
            Loading links…
          </p>
        ) : links.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-6 text-center text-sm text-zinc-500">
            No magic links yet. Enter a website above and generate one.
          </p>
        ) : (
          <ul className="space-y-2">
            {links.map((link) => {
              const demoUrl = `${origin}/demo/${link.token}`;
              return (
                <li
                  key={link.id}
                  className="rounded-xl border border-zinc-200 bg-zinc-50/40 p-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p
                        className="truncate text-sm font-medium text-zinc-800"
                        title={link.targetUrl}
                      >
                        {link.targetUrl}
                      </p>
                      <p className="mt-0.5 text-[11px] text-zinc-400">
                        Created {formatDate(link.createdAt)}
                        {link.lastOpenedAt
                          ? ` · Last opened ${formatDate(link.lastOpenedAt)}`
                          : ""}
                      </p>
                      <p className="mt-1.5 break-all font-mono text-[11px] leading-relaxed text-zinc-500">
                        {demoUrl}
                      </p>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void copyLink(link)}
                        className={smallButtonClass}
                      >
                        {copiedId === link.id ? "Copied" : "Copy"}
                      </button>
                      <a
                        href={demoUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className={`${smallButtonClass} no-underline`}
                      >
                        Open
                      </a>
                      <button
                        type="button"
                        onClick={() => void deleteLink(link.id)}
                        disabled={deletingId === link.id}
                        className={deleteButtonClass}
                      >
                        {deletingId === link.id ? "Deleting…" : "Delete"}
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
