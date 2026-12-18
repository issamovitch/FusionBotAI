"use client";

import Link from "next/link";
import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type FormEvent,
} from "react";

import {
  deleteButtonClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { providerLabel } from "@/lib/ai/models";
import type { AiProviderName } from "@/lib/ai/types";
import { formatFileSize } from "@/lib/flows/files";
import type { KnowledgeBaseAccessResult } from "@/lib/knowledge/access";
import {
  KB_ALLOWED_FILE_LABEL,
  KB_MAX_FILES_PER_BOT,
  KB_MAX_FILE_SIZE_BYTES,
  KB_MAX_FILE_SIZE_MB,
  KB_SEARCH_LIMIT,
  knowledgeFileKindFromName,
} from "@/lib/knowledge/config";
import type { KnowledgeFileRow } from "@/lib/knowledge/rows";
import { toastSuccess } from "@/lib/toast";

type ListResponse = {
  access?: KnowledgeBaseAccessResult;
  files?: KnowledgeFileRow[];
  limits?: {
    maxFiles: number;
    maxFileSizeBytes: number;
    maxFileSizeMb: number;
  };
  error?: string;
};

type Limits = {
  maxFiles: number;
  maxFileSizeBytes: number;
  maxFileSizeMb: number;
};

type SearchChunk = {
  id: string;
  fileId: string;
  fileName: string;
  content: string;
  vectorScore: number;
  vectorRank: number | null;
  keywordRank: number | null;
  keywordScore: number | null;
  rrfScore: number;
  rank: number;
  passesThreshold: boolean;
};

type SearchResponse = {
  provider?: AiProviderName | null;
  model?: string | null;
  threshold?: number | null;
  chunks?: SearchChunk[];
  error?: string;
};

function formatScore(value: number): string {
  return Number.isFinite(value) ? value.toFixed(3) : "0.000";
}

function formatUploadDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString(undefined, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function StatusBadge({ status }: { status: string }) {
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        Ready
      </span>
    );
  }
  if (status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-semibold text-red-700 ring-1 ring-red-200">
        <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
        Failed
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2 py-0.5 text-[10px] font-semibold text-sky-700 ring-1 ring-sky-200">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-sky-500" />
      Processing
    </span>
  );
}

export function KnowledgeBasePanel({ botId }: { botId: string }) {
  const [files, setFiles] = useState<KnowledgeFileRow[]>([]);
  const [access, setAccess] = useState<KnowledgeBaseAccessResult | null>(null);
  const [limits, setLimits] = useState<Limits>({
    maxFiles: KB_MAX_FILES_PER_BOT,
    maxFileSizeBytes: KB_MAX_FILE_SIZE_BYTES,
    maxFileSizeMb: KB_MAX_FILE_SIZE_MB,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [busyFileId, setBusyFileId] = useState<string | null>(null);
  const [testQuestion, setTestQuestion] = useState("");
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchResult, setSearchResult] = useState<SearchResponse | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const hasProcessing = files.some((file) => file.status === "processing");
  const blocked = access !== null && !access.allowed;
  const allowed = access?.allowed === true;
  const atLimit = files.length >= limits.maxFiles;

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    fetch(`/api/chatbots/${botId}/knowledge-base`, {
      cache: "no-store",
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as ListResponse;
        if (!response.ok) {
          throw new Error(data.error || "Could not load the Knowledge Base.");
        }
        return data;
      })
      .then((data) => {
        if (cancelled) return;
        setFiles(data.files ?? []);
        setAccess(data.access ?? null);
        if (data.limits) setLimits(data.limits);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        if (
          loadError instanceof DOMException &&
          loadError.name === "AbortError"
        ) {
          return;
        }
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load the Knowledge Base.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [botId]);

  // Live status while background processing is running.
  useEffect(() => {
    if (!hasProcessing) return;
    let cancelled = false;
    const timer = window.setInterval(() => {
      fetch(`/api/chatbots/${botId}/knowledge-base`, { cache: "no-store" })
        .then(async (response) => {
          if (!response.ok) return null;
          return (await response.json().catch(() => ({}))) as ListResponse;
        })
        .then((data) => {
          if (cancelled || !data) return;
          if (Array.isArray(data.files)) setFiles(data.files);
          if (data.access) setAccess(data.access);
          if (data.limits) setLimits(data.limits);
        })
        .catch(() => undefined);
    }, 1500);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [botId, hasProcessing]);

  function validateClientFile(file: File, alreadyQueued: number): string | null {
    if (!knowledgeFileKindFromName(file.name)) {
      return `Only ${KB_ALLOWED_FILE_LABEL} files are supported.`;
    }
    if (file.size <= 0) {
      return `“${file.name}” is empty. Choose a file with content.`;
    }
    if (file.size > limits.maxFileSizeBytes) {
      return `“${file.name}” is too large. The maximum file size is ${limits.maxFileSizeMb} MB.`;
    }
    if (files.length + alreadyQueued >= limits.maxFiles) {
      return `You have reached the ${limits.maxFiles}-file limit. Delete a file before uploading another.`;
    }
    return null;
  }

  async function uploadFiles(selected: File[]) {
    if (uploading || selected.length === 0 || !allowed) return;
    setError(null);
    setUploading(true);
    let uploadedCount = 0;

    try {
      for (const file of selected) {
        const validation = validateClientFile(file, uploadedCount);
        if (validation) throw new Error(validation);

        const form = new FormData();
        form.append("file", file);
        const response = await fetch(
          `/api/chatbots/${botId}/knowledge-base/files`,
          {
            method: "POST",
            body: form,
          },
        );
        const data = (await response.json().catch(() => ({}))) as {
          file?: KnowledgeFileRow;
          error?: string;
        };
        if (!response.ok || !data.file) {
          throw new Error(data.error || "Could not upload the file.");
        }
        const uploaded = data.file;
        setFiles((current) => [
          uploaded,
          ...current.filter((entry) => entry.id !== uploaded.id),
        ]);
        uploadedCount += 1;
      }

      if (uploadedCount > 0) {
        toastSuccess(
          uploadedCount === 1
            ? "File uploaded. Processing started."
            : `${uploadedCount} files uploaded. Processing started.`,
        );
      }
    } catch (uploadError) {
      setError(
        uploadError instanceof Error
          ? uploadError.message
          : "Could not upload the file.",
      );
    } finally {
      setUploading(false);
      setDragActive(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  async function reindexFile(file: KnowledgeFileRow) {
    if (busyFileId) return;
    setBusyFileId(file.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/knowledge-base/files/${file.id}/reindex`,
        { method: "POST" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        file?: KnowledgeFileRow;
        error?: string;
      };
      if (!response.ok || !data.file) {
        throw new Error(data.error || "Could not start re-indexing.");
      }
      const updated = data.file;
      setFiles((current) =>
        current.map((entry) => (entry.id === file.id ? updated : entry)),
      );
      toastSuccess("Re-indexing started.");
    } catch (reindexError) {
      setError(
        reindexError instanceof Error
          ? reindexError.message
          : "Could not start re-indexing.",
      );
    } finally {
      setBusyFileId(null);
    }
  }

  async function deleteFile(file: KnowledgeFileRow) {
    if (busyFileId) return;
    if (
      !window.confirm(
        `Delete “${file.name}”? This permanently removes the file and all its chunks.`,
      )
    ) {
      return;
    }
    setBusyFileId(file.id);
    setError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/knowledge-base/files/${file.id}`,
        { method: "DELETE" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not delete the file.");
      }
      setFiles((current) => current.filter((entry) => entry.id !== file.id));
      toastSuccess("File deleted.");
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Could not delete the file.",
      );
    } finally {
      setBusyFileId(null);
    }
  }

  async function searchKnowledge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const question = testQuestion.trim();
    if (!question || searching || !allowed) return;
    setSearching(true);
    setSearchError(null);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/knowledge-base/search`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ question }),
        },
      );
      const data = (await response.json().catch(() => ({}))) as SearchResponse;
      if (!response.ok) {
        throw new Error(
          data.error || "Could not search the Knowledge Base.",
        );
      }
      setSearchResult(data);
    } catch (searchFailure) {
      setSearchResult(null);
      setSearchError(
        searchFailure instanceof Error
          ? searchFailure.message
          : "Could not search the Knowledge Base.",
      );
    } finally {
      setSearching(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (uploading || !allowed) return;
    const selected = Array.from(event.dataTransfer.files);
    if (selected.length > 0) void uploadFiles(selected);
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight text-zinc-900">
            Knowledge Base
          </h2>
          <p className="mt-0.5 text-sm text-zinc-500">
            Upload PDF, DOCX or TXT documents the chatbot can use for answers.
          </p>
        </div>
        <div className="text-right text-xs text-zinc-500">
          <p className="font-semibold text-zinc-700">
            {files.length} of {limits.maxFiles} files
          </p>
          <p className="mt-0.5">
            Max {limits.maxFileSizeMb} MB per file · {KB_ALLOWED_FILE_LABEL}
          </p>
        </div>
      </div>

      {blocked && access ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3.5 text-sm text-amber-900">
          <p className="font-semibold">Knowledge Base needs your own AI key</p>
          <p className="mt-1 text-xs leading-relaxed text-amber-800">
            {access.message}
          </p>
          <Link
            href={`/dashboard/chatbots/${botId}`}
            className="mt-3 inline-flex items-center rounded-lg border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 no-underline shadow-sm transition hover:bg-amber-50"
          >
            Open model settings
          </Link>
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
        >
          {error}
        </div>
      ) : null}

      {!blocked && allowed ? (
        <div
          onDragOver={(event) => {
            event.preventDefault();
            if (!uploading) {
              event.dataTransfer.dropEffect = "copy";
              setDragActive(true);
            }
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={onDrop}
          className={`rounded-2xl border-2 border-dashed px-5 py-7 text-center transition ${
            dragActive
              ? "border-brand-400 bg-brand-50/70"
              : "border-zinc-300 bg-zinc-50/50"
          }`}
        >
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-white text-zinc-500 shadow-sm ring-1 ring-zinc-200">
            <svg
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M12 16V4m0 0-4 4m4-4 4 4M5 20h14"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <p className="mt-3 text-sm font-medium text-zinc-800">
            Drag and drop files here
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            PDF, DOCX or TXT · max {limits.maxFileSizeMb} MB each
          </p>
          <div className="mt-3">
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              disabled={uploading || atLimit}
              className={primaryButtonClass}
            >
              {uploading ? "Uploading…" : "Choose files"}
            </button>
            <input
              ref={inputRef}
              type="file"
              multiple
              accept=".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain"
              onChange={(event) => {
                const selected = event.target.files
                  ? Array.from(event.target.files)
                  : [];
                if (selected.length > 0) void uploadFiles(selected);
              }}
              disabled={uploading || atLimit}
              className="sr-only"
            />
          </div>
          {atLimit ? (
            <p className="mt-3 text-xs font-medium text-amber-700">
              You have reached the {limits.maxFiles}-file limit. Delete a file
              before uploading another.
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-zinc-800">Files</h3>
          {hasProcessing ? (
            <span className="text-xs text-zinc-400">
              Processing files update automatically…
            </span>
          ) : null}
        </div>

        {loading && files.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-8 text-center text-sm text-zinc-500">
            Loading files…
          </p>
        ) : files.length === 0 ? (
          <p className="rounded-xl border border-dashed border-zinc-200 px-4 py-8 text-center text-sm text-zinc-500">
            No files uploaded yet.
          </p>
        ) : (
          <ul className="space-y-2">
            {files.map((file) => {
              const busy = busyFileId === file.id;
              return (
                <li
                  key={file.id}
                  className="rounded-xl border border-zinc-200 bg-white p-3.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className="truncate text-sm font-semibold text-zinc-800"
                          title={file.name}
                        >
                          {file.name}
                        </span>
                        <StatusBadge status={file.status} />
                      </div>
                      <p className="mt-1 text-[11px] text-zinc-400">
                        {formatFileSize(file.size)} · Uploaded{" "}
                        {formatUploadDate(file.createdAt)}
                        {file.status === "ready" && file.chunkCount > 0
                          ? ` · ${file.chunkCount} chunk${
                              file.chunkCount === 1 ? "" : "s"
                            }`
                          : ""}
                      </p>
                      {file.status === "failed" ? (
                        <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs leading-relaxed text-red-700">
                          {file.error ||
                            "The file could not be processed. Try re-indexing it."}
                        </p>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void reindexFile(file)}
                        disabled={
                          busy ||
                          blocked ||
                          file.status === "processing"
                        }
                        className={smallButtonClass}
                      >
                        Re-index
                      </button>
                      <button
                        type="button"
                        onClick={() => void deleteFile(file)}
                        disabled={busy}
                        className={deleteButtonClass}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {allowed ? (
        <div className="rounded-2xl border border-zinc-200 bg-white p-4">
          <div>
            <h3 className="text-sm font-semibold text-zinc-800">Test search</h3>
            <p className="mt-0.5 text-xs text-zinc-500">
              Ask a question to see the top chunks from hybrid search (vector +
              keyword), their scores, merged rank and which ones would be sent
              to the AI.
            </p>
          </div>
          <form
            onSubmit={(event) => void searchKnowledge(event)}
            className="mt-3 flex flex-col gap-2 sm:flex-row"
          >
            <input
              type="text"
              value={testQuestion}
              onChange={(event) => setTestQuestion(event.target.value)}
              placeholder="Ask a question…"
              maxLength={4000}
              disabled={searching}
              className="min-w-0 flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-2 focus:ring-brand-100 disabled:bg-zinc-50 disabled:text-zinc-500"
            />
            <button
              type="submit"
              disabled={searching || !testQuestion.trim()}
              className={primaryButtonClass}
            >
              {searching ? "Searching…" : "Search"}
            </button>
          </form>
          {searchError ? (
            <div
              role="alert"
              className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
            >
              {searchError}
            </div>
          ) : null}
          {searchResult ? (
            <div className="mt-4 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-500">
                <span>
                  Top {KB_SEARCH_LIMIT} chunks
                  {typeof searchResult.threshold === "number"
                    ? ` · vector threshold floor ${formatScore(
                        searchResult.threshold,
                      )} (keyword matches skip the floor)`
                    : ""}
                </span>
                {searchResult.provider ? (
                  <span>
                    {providerLabel(searchResult.provider)}
                    {searchResult.model ? ` · ${searchResult.model}` : ""}
                  </span>
                ) : null}
              </div>
              {(searchResult.chunks ?? []).length === 0 ? (
                <p className="rounded-lg border border-dashed border-zinc-200 px-3.5 py-3 text-xs text-zinc-500">
                  No matching chunks found. Upload and process files for this
                  chatbot&apos;s current AI provider to search them here.
                </p>
              ) : (
                <ul className="space-y-2">
                  {(searchResult.chunks ?? []).map((chunk) => (
                    <li
                      key={chunk.id}
                      className={`rounded-xl border p-3.5 ${
                        chunk.passesThreshold
                          ? "border-emerald-200 bg-emerald-50/40"
                          : "border-zinc-200 bg-zinc-50/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p
                            className="truncate text-sm font-semibold text-zinc-800"
                            title={chunk.fileName}
                          >
                            {chunk.fileName}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-500">
                            <span>
                              Merged rank #{chunk.rank}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              Vector score {formatScore(chunk.vectorScore)}
                              {chunk.vectorRank !== null
                                ? ` (#${chunk.vectorRank})`
                                : ""}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>
                              {chunk.keywordRank !== null
                                ? `Keyword rank #${chunk.keywordRank} (score ${formatScore(
                                    chunk.keywordScore ?? 0,
                                  )})`
                                : "No keyword match"}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>RRF {formatScore(chunk.rrfScore)}</span>
                          </div>
                        </div>
                        <span
                          className={
                            chunk.passesThreshold
                              ? "inline-flex items-center rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 ring-1 ring-emerald-200"
                              : "inline-flex items-center rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold text-zinc-600 ring-1 ring-zinc-200"
                          }
                        >
                          {chunk.passesThreshold
                            ? "Sent to AI"
                            : "Not sent to AI (below vector floor)"}
                        </span>
                      </div>
                      <p className="mt-2 max-h-64 overflow-y-auto whitespace-pre-wrap break-words text-xs leading-relaxed text-zinc-700">
                        {chunk.content}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
