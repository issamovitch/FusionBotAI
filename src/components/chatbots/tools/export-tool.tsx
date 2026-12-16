"use client";

import { useState } from "react";

import {
  inputClass,
  labelClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";

function filenameFromResponse(response: Response, fallback: string): string {
  const header = response.headers.get("content-disposition") ?? "";
  const match = /filename="?([^";]+)"?/i.exec(header);
  return match?.[1]?.trim() || fallback;
}

async function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportTool({ botId }: { botId: string }) {
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");
  const [downloading, setDownloading] = useState<
    "contacts" | "conversations" | null
  >(null);
  const [error, setError] = useState<string | null>(null);

  async function download(kind: "contacts" | "conversations") {
    if (downloading) return;
    setError(null);

    if (kind === "conversations" && fromDate && toDate && fromDate > toDate) {
      setError("The start date must be before the end date.");
      return;
    }

    const params = new URLSearchParams();
    if (kind === "conversations") {
      if (fromDate) params.set("from", fromDate);
      if (toDate) params.set("to", toDate);
    }
    const query = params.toString();
    const url =
      `/api/chatbots/${botId}/export/${kind}` + (query ? `?${query}` : "");

    setDownloading(kind);
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as {
          error?: string;
        };
        throw new Error(data.error || "Could not generate the export.");
      }
      const blob = await response.blob();
      const fallback = `${kind}.csv`;
      await saveBlob(blob, filenameFromResponse(response, fallback));
    } catch (downloadError) {
      setError(
        downloadError instanceof Error
          ? downloadError.message
          : "Could not generate the export.",
      );
    } finally {
      setDownloading(null);
    }
  }

  return (
    <div className="space-y-5">
      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="flex flex-col justify-between gap-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-800">
              Contacts CSV
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Every contact with all profile fields, tags, created date and one
              column per custom attribute.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void download("contacts")}
            disabled={downloading !== null}
            className={primaryButtonClass}
          >
            {downloading === "contacts"
              ? "Preparing CSV…"
              : "Download contacts CSV"}
          </button>
        </div>

        <div className="space-y-4 rounded-xl border border-zinc-200 bg-zinc-50/60 p-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-800">
              Conversations CSV
            </h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-500">
              Messages with contact, date, sender, message text and a transcript
              column for voice messages. Optionally filter by date range.
            </p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="export-from" className={labelClass}>
                From
              </label>
              <input
                id="export-from"
                type="date"
                value={fromDate}
                onChange={(event) => {
                  setFromDate(event.target.value);
                  setError(null);
                }}
                disabled={downloading !== null}
                className={inputClass}
              />
            </div>
            <div>
              <label htmlFor="export-to" className={labelClass}>
                To
              </label>
              <input
                id="export-to"
                type="date"
                value={toDate}
                onChange={(event) => {
                  setToDate(event.target.value);
                  setError(null);
                }}
                disabled={downloading !== null}
                className={inputClass}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void download("conversations")}
              disabled={downloading !== null}
              className={primaryButtonClass}
            >
              {downloading === "conversations"
                ? "Preparing CSV…"
                : "Download conversations CSV"}
            </button>
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate("");
                  setToDate("");
                  setError(null);
                }}
                disabled={downloading !== null}
                className={smallButtonClass}
              >
                Clear dates
              </button>
            )}
          </div>
        </div>
      </div>

      <p className="text-xs leading-relaxed text-zinc-500">
        CSV files are generated on the server and only for this chatbot&apos;s
        owner or an admin. Test-chat contacts are not included.
      </p>
    </div>
  );
}
