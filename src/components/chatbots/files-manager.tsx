"use client";

/* eslint-disable @next/next/no-img-element -- uploaded media previews use arbitrary agency files. */

import { useEffect, useMemo, useRef, useState } from "react";

import { FlowNodeIcon } from "@/components/flows/node-icon";
import {
  dangerButtonClass,
  deleteButtonClass,
  primaryButtonClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { Modal } from "@/components/ui/modal";
import {
  IconAlert,
  IconCopy,
  IconExternal,
  IconRefresh,
  IconSearch,
  IconTrash,
  IconUpload,
  IconWarning,
  IconX,
} from "@/components/ui/icons";
import {
  FILE_KINDS,
  FILE_KIND_LABELS,
  fileExtension,
  formatFileDate,
  formatFileSize,
  kindFromFileName,
  type BotFile,
} from "@/lib/flows/files";
import type { MediaNodeType } from "@/lib/flows/media";
import { uploadFlowFile, uploadLimitMb } from "@/lib/flows/upload-client";
import { toastSuccess } from "@/lib/toast";

type KindFilter = "all" | MediaNodeType;
type SortMode = "newest" | "oldest" | "name" | "largest" | "smallest";

const FILTER_LABELS: Record<KindFilter, string> = {
  all: "All files",
  image: "Images",
  gif: "GIFs",
  video: "Videos",
  audio: "Audio",
  file: "Files",
};

const KIND_STYLE: Record<
  MediaNodeType,
  { badge: string; icon: string; bg: string }
> = {
  image: {
    badge: "bg-sky-100 text-sky-700 ring-sky-200",
    icon: "text-sky-500",
    bg: "from-sky-50 via-white to-indigo-50",
  },
  gif: {
    badge: "bg-violet-100 text-violet-700 ring-violet-200",
    icon: "text-violet-500",
    bg: "from-violet-50 via-white to-fuchsia-50",
  },
  video: {
    badge: "bg-rose-100 text-rose-700 ring-rose-200",
    icon: "text-rose-500",
    bg: "from-rose-50 via-white to-orange-50",
  },
  audio: {
    badge: "bg-amber-100 text-amber-800 ring-amber-200",
    icon: "text-amber-600",
    bg: "from-amber-50 via-white to-yellow-50",
  },
  file: {
    badge: "bg-emerald-100 text-emerald-700 ring-emerald-200",
    icon: "text-emerald-600",
    bg: "from-emerald-50 via-white to-teal-50",
  },
};

const UPLOAD_ACCEPT =
  "image/png,image/jpeg,image/webp,image/avif,image/gif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm,.pdf,.zip,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.rtf";

function kindForFile(file: File): MediaNodeType {
  const type = (file.type || "").toLowerCase();
  if (type === "image/gif") return "gif";
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return kindFromFileName(file.name);
}

function FilePreview({ file }: { file: BotFile }) {
  if (file.kind === "image" || file.kind === "gif") {
    return (
      <img
        src={file.url}
        alt={file.displayName}
        loading="lazy"
        className="h-full w-full object-contain p-1"
      />
    );
  }

  if (file.kind === "video") {
    return (
      <video
        src={file.url}
        controls
        preload="metadata"
        className="h-full w-full bg-zinc-950 object-contain"
      />
    );
  }

  if (file.kind === "audio") {
    return (
      <div className="flex h-full w-full items-center justify-center gap-1 px-1.5">
        <span
          className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-white shadow-sm ring-1 ring-zinc-200 ${KIND_STYLE.audio.icon}`}
        >
          <FlowNodeIcon type="audio" className="!h-3 !w-3" />
        </span>
        <audio
          src={file.url}
          controls
          preload="metadata"
          className="min-w-0 flex-1"
        />
      </div>
    );
  }

  return (
    <div className="flex h-full w-full flex-col items-center justify-center gap-1 px-2 text-center">
      <span
        className={`flex h-6 w-6 items-center justify-center rounded-lg bg-white shadow-sm ring-1 ring-zinc-200 ${KIND_STYLE.file.icon}`}
      >
        <FlowNodeIcon type="file" className="!h-3 !w-3" />
      </span>
      <span className="rounded bg-white px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide text-zinc-500 ring-1 ring-zinc-200">
        {fileExtension(file.name) || "FILE"}
      </span>
    </div>
  );
}

function FileCard({
  file,
  onCopy,
  onDelete,
  onInsert,
}: {
  file: BotFile;
  onCopy: (file: BotFile) => void;
  onDelete: (file: BotFile) => void;
  onInsert?: (file: BotFile) => void;
}) {
  const style = KIND_STYLE[file.kind];

  return (
    <article className="group flex aspect-square w-full flex-col overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-sm transition hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-md">
      <div
        className={`relative min-h-0 flex-1 overflow-hidden bg-gradient-to-br ${style.bg}`}
      >
        <div className="flex h-full w-full items-center justify-center">
          <FilePreview file={file} />
        </div>
        <span
          className={`absolute left-1.5 top-1.5 rounded-full px-1.5 py-0.5 text-[8px] font-bold uppercase tracking-wide ring-1 ${style.badge}`}
        >
          {FILE_KIND_LABELS[file.kind]}
        </span>
        {file.usedBy.length > 0 ? (
          <span
            className="absolute right-1.5 top-1.5 rounded-full bg-white/90 px-1.5 py-0.5 text-[8px] font-semibold text-zinc-600 shadow-sm ring-1 ring-zinc-200"
            title={`Used in ${file.usedBy.join(", ")}`}
          >
            Used in {file.usedBy.length}
          </span>
        ) : null}
      </div>

      <div className="flex shrink-0 flex-col p-2">
        <div className="flex items-start justify-between gap-1.5">
          <div className="min-w-0">
            <p
              className="truncate text-[11px] font-semibold leading-4 text-zinc-900"
              title={file.displayName}
            >
              {file.displayName}
            </p>
            <p
              className="truncate text-[9px] leading-3 text-zinc-400"
              title={file.name}
            >
              {file.name}
            </p>
          </div>
          <span className="shrink-0 rounded-md bg-zinc-50 px-1.5 py-0.5 text-[8px] font-semibold text-zinc-500 ring-1 ring-zinc-200">
            {formatFileSize(file.size)}
          </span>
        </div>

        <p className="mt-1 text-[9px] leading-3 text-zinc-400">
          Uploaded {formatFileDate(file.createdAt)}
        </p>

        <div
          className={`mt-2 border-t border-zinc-100 pt-1.5 ${
            onInsert ? "grid grid-cols-2 gap-1" : "flex items-center gap-1"
          }`}
        >
          {onInsert ? (
            <button
              type="button"
              onClick={() => onInsert(file)}
              title="Insert this file"
              className="inline-flex w-full items-center justify-center gap-0.5 rounded-md bg-brand-600 px-1.5 py-1 text-[9px] font-semibold text-white shadow-sm transition hover:bg-brand-700"
            >
              Insert
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => onCopy(file)}
            title="Copy file URL"
            className={`inline-flex items-center justify-center gap-0.5 rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-[9px] font-semibold text-zinc-600 transition hover:bg-zinc-50 ${
              onInsert ? "w-full" : ""
            }`}
          >
            <IconCopy />
            Copy
          </button>
          <a
            href={file.url}
            target="_blank"
            rel="noreferrer"
            title="Open file"
            className={`inline-flex items-center justify-center gap-0.5 rounded-md border border-zinc-300 bg-white px-1.5 py-1 text-[9px] font-semibold text-zinc-600 no-underline transition hover:bg-zinc-50 ${
              onInsert ? "w-full" : ""
            }`}
          >
            <IconExternal />
            Open
          </a>
          <button
            type="button"
            onClick={() => onDelete(file)}
            className={`${deleteButtonClass} ${
              onInsert ? "w-full" : "ml-auto"
            } !gap-0.5 !px-1.5 !py-1 !text-[9px]`}
          >
            <IconTrash />
            Delete
          </button>
        </div>
      </div>
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl border border-zinc-200 bg-zinc-50/70 px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wide text-zinc-400">
        {label}
      </p>
      <p className="mt-0.5 text-lg font-semibold text-zinc-900">{value}</p>
    </div>
  );
}

export function FilesManager({
  botId,
  initialFiles,
  initialKindFilter = "all",
  onInsert,
}: {
  botId: string;
  /** Server-loaded files on the Files page; omit to load from the API (picker). */
  initialFiles?: BotFile[];
  /** Preselected kind filter (media nodes open the picker on their own kind). */
  initialKindFilter?: KindFilter;
  onInsert?: (file: BotFile) => void;
}) {
  const [files, setFiles] = useState<BotFile[]>(initialFiles ?? []);
  const [loading, setLoading] = useState(initialFiles === undefined);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>(initialKindFilter);
  const [sort, setSort] = useState<SortMode>("newest");
  const [refreshing, setRefreshing] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [maxMb, setMaxMb] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BotFile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    uploadLimitMb(botId)
      .then((value) => {
        if (!cancelled) setMaxMb(value);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [botId]);

  useEffect(() => {
    if (initialFiles !== undefined) return;
    let cancelled = false;
    fetch(`/api/chatbots/${botId}/files`, { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json().catch(() => ({}))) as {
          files?: BotFile[];
          error?: string;
        };
        if (!response.ok || !data.files) {
          throw new Error(data.error || "Could not load files.");
        }
        return data.files;
      })
      .then((rows) => {
        if (cancelled) return;
        setFiles(rows);
        setError(null);
      })
      .catch((loadError: unknown) => {
        if (cancelled) return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Could not load files.",
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [botId, initialFiles]);

  async function refresh(silent = false) {
    if (!silent) setRefreshing(true);
    setError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/files`, {
        cache: "no-store",
      });
      const data = (await response.json().catch(() => ({}))) as {
        files?: BotFile[];
        error?: string;
      };
      if (!response.ok || !data.files) {
        setError(data.error || "Could not load files.");
        return;
      }
      setFiles(data.files);
    } catch {
      setError("Network error. Please try again.");
    } finally {
      if (!silent) setRefreshing(false);
    }
  }

  async function uploadFiles(selection: FileList | File[]) {
    const chosen = Array.from(selection);
    if (chosen.length === 0 || uploading) return;

    setUploading(true);
    setError(null);
    const failures: string[] = [];
    for (const file of chosen) {
      try {
        await uploadFlowFile(botId, file, kindForFile(file));
      } catch (uploadError) {
        failures.push(
          `${file.name}: ${
            uploadError instanceof Error ? uploadError.message : "Upload failed."
          }`,
        );
      }
    }
    await refresh(true);
    setUploading(false);

    if (failures.length > 0) {
      setError(failures.slice(0, 3).join(" "));
    } else {
      toastSuccess(
        `${chosen.length} file${chosen.length === 1 ? "" : "s"} uploaded.`,
      );
    }
  }

  async function copyFileUrl(file: BotFile) {
    try {
      const url = `${window.location.origin}${file.url}`;
      await navigator.clipboard.writeText(url);
      toastSuccess("File URL copied.");
    } catch {
      setError("Could not copy the file URL.");
    }
  }

  function openDelete(file: BotFile) {
    setDeleteTarget(file);
    setDeleteError(null);
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      const response = await fetch(`/api/chatbots/${botId}/files`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: deleteTarget.name }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!response.ok) {
        setDeleteError(data.error || "Could not delete this file.");
        return;
      }
      setFiles((current) =>
        current.filter((file) => file.name !== deleteTarget.name),
      );
      setDeleteTarget(null);
      toastSuccess("File deleted.");
    } catch {
      setDeleteError("Network error. Please try again.");
    } finally {
      setDeleting(false);
    }
  }

  const counts = useMemo(() => {
    const result: Record<KindFilter, number> = {
      all: files.length,
      image: 0,
      gif: 0,
      video: 0,
      audio: 0,
      file: 0,
    };
    for (const file of files) result[file.kind] += 1;
    return result;
  }, [files]);

  const totalSize = useMemo(
    () => files.reduce((total, file) => total + file.size, 0),
    [files],
  );

  const filters: { id: KindFilter; count: number }[] = [
    { id: "all", count: counts.all },
    ...FILE_KINDS.map((kind) => ({ id: kind as KindFilter, count: counts[kind] })),
  ];

  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const list = files.filter((file) => {
      if (kindFilter !== "all" && file.kind !== kindFilter) return false;
      if (!needle) return true;
      return (
        file.displayName.toLowerCase().includes(needle) ||
        file.name.toLowerCase().includes(needle) ||
        file.usedBy.some((name) => name.toLowerCase().includes(needle))
      );
    });
    return [...list].sort((a, b) => {
      if (sort === "oldest") return a.createdAt.localeCompare(b.createdAt);
      if (sort === "name") {
        return a.displayName.localeCompare(b.displayName, undefined, {
          sensitivity: "base",
        });
      }
      if (sort === "largest") return b.size - a.size;
      if (sort === "smallest") return a.size - b.size;
      return b.createdAt.localeCompare(a.createdAt);
    });
  }, [files, kindFilter, query, sort]);

  return (
    <>
      <div className="space-y-5">
        <section className="rounded-2xl border border-zinc-200 bg-white p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-base font-semibold text-zinc-900">
                File library
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                Uploads from flow nodes and direct uploads appear here. Copy a
                file URL into any media node.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => void refresh()}
                disabled={refreshing}
              >
                <IconRefresh />
                {refreshing ? "Refreshing…" : "Refresh"}
              </button>
              <button
                type="button"
                className={primaryButtonClass}
                onClick={() => fileInputRef.current?.click()}
                disabled={uploading}
              >
                <IconUpload />
                {uploading ? "Uploading…" : "Upload files"}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept={UPLOAD_ACCEPT}
                className="hidden"
                onChange={(event) => {
                  const selected = event.target.files;
                  if (selected && selected.length > 0) {
                    void uploadFiles(selected);
                  }
                  event.target.value = "";
                }}
              />
            </div>
          </div>

          <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Total files" value={String(files.length)} />
            <Stat label="Storage used" value={formatFileSize(totalSize)} />
            <Stat
              label="Images & GIFs"
              value={String(counts.image + counts.gif)}
            />
            <Stat
              label="Video & Audio"
              value={String(counts.video + counts.audio)}
            />
          </div>

          <div
            onDragOver={(event) => {
              event.preventDefault();
              event.dataTransfer.dropEffect = "copy";
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragActive(false);
              if (event.dataTransfer.files.length > 0) {
                void uploadFiles(event.dataTransfer.files);
              }
            }}
            className={`mt-4 rounded-xl border border-dashed px-4 py-4 text-center transition ${
              dragActive
                ? "border-brand-400 bg-brand-50"
                : "border-zinc-300 bg-zinc-50/70"
            }`}
          >
            <div className="flex flex-col items-center justify-center gap-1.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-brand-600 shadow-sm ring-1 ring-zinc-200">
                <IconUpload />
              </span>
              <p className="text-xs font-semibold text-zinc-700">
                {uploading ? "Uploading files…" : "Drag & drop files here"}
              </p>
              <p className="text-[11px] text-zinc-500">
                Images, GIFs, video, audio and documents
                {maxMb ? ` · up to ${maxMb} MB each` : ""}
              </p>
            </div>
          </div>
        </section>

        {error ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-700"
          >
            <IconAlert />
            <span>{error}</span>
            <button
              type="button"
              onClick={() => setError(null)}
              aria-label="Dismiss error"
              className="ml-auto rounded p-0.5 text-red-400 transition hover:bg-red-100 hover:text-red-700"
            >
              <IconX />
            </button>
          </div>
        ) : null}

        <section className="overflow-hidden rounded-2xl border border-zinc-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-zinc-200 px-4 py-4 sm:px-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {filters.map((filter) => {
                const active = kindFilter === filter.id;
                return (
                  <button
                    key={filter.id}
                    type="button"
                    onClick={() => setKindFilter(filter.id)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold transition ${
                      active
                        ? "bg-brand-600 text-white shadow-sm"
                        : "bg-zinc-100 text-zinc-600 hover:bg-zinc-200"
                    }`}
                  >
                    {FILTER_LABELS[filter.id]}
                    <span
                      className={`text-[10px] ${
                        active ? "text-white/80" : "text-zinc-400"
                      }`}
                    >
                      {filter.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
              <label className="relative block">
                <span className="sr-only">Search files</span>
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-zinc-400">
                  <IconSearch />
                </span>
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Search files"
                  className="w-full rounded-lg border border-zinc-300 bg-white py-2 pl-9 pr-3 text-sm text-zinc-900 shadow-sm outline-none transition placeholder:text-zinc-400 focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15 sm:w-56"
                />
              </label>
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortMode)}
                aria-label="Sort files"
                className="rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs font-medium text-zinc-600 shadow-sm outline-none transition focus:border-brand-500 focus:ring-4 focus:ring-brand-500/15"
              >
                <option value="newest">Newest first</option>
                <option value="oldest">Oldest first</option>
                <option value="name">Name A–Z</option>
                <option value="largest">Largest first</option>
                <option value="smallest">Smallest first</option>
              </select>
            </div>
          </div>

          {loading ? (
            <div className="px-5 py-16 text-center text-sm text-zinc-500">
              Loading files…
            </div>
          ) : visible.length === 0 ? (
            <div className="px-5 py-16 text-center">
              <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-100 text-zinc-400 ring-1 ring-zinc-200">
                <IconUpload />
              </span>
              <p className="mt-3 text-sm font-medium text-zinc-700">
                {files.length === 0
                  ? "No files uploaded yet"
                  : "No files match your search"}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                {files.length === 0
                  ? "Use Upload files above, or upload from any Image, GIF, Video, Audio or File node."
                  : "Try another search or filter."}
              </p>
              {files.length === 0 ? (
                <button
                  type="button"
                  className={`${primaryButtonClass} mt-4`}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <IconUpload />
                  Upload files
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 p-3 sm:grid-cols-4 sm:p-4 lg:grid-cols-6">
              {visible.map((file) => (
                <FileCard
                  key={file.name}
                  file={file}
                  onCopy={(entry) => void copyFileUrl(entry)}
                  onDelete={openDelete}
                  onInsert={onInsert}
                />
              ))}
            </div>
          )}
        </section>
      </div>

      {deleteTarget ? (
        <Modal
          key={`delete-file-${deleteTarget.name}`}
          onClose={() => {
            if (!deleting) {
              setDeleteTarget(null);
              setDeleteError(null);
            }
          }}
          labelledBy="delete-file-title"
          widthClass="max-w-md"
        >
          <div className="px-5 py-5">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-red-50 text-red-600 ring-1 ring-red-100">
              <IconWarning />
            </span>
            <h2
              id="delete-file-title"
              className="mt-4 text-base font-semibold text-zinc-900"
            >
              Delete this file?
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">
              <span className="font-medium text-zinc-900">
                {deleteTarget.displayName}
              </span>{" "}
              will be removed from the file library. This cannot be undone.
            </p>
            {deleteTarget.usedBy.length > 0 ? (
              <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">
                Used in {deleteTarget.usedBy.join(", ")}. Those nodes will no
                longer find this file after it is deleted.
              </p>
            ) : null}
            {deleteError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {deleteError}
              </p>
            ) : null}
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className={smallButtonClass}
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
              >
                <IconX />
                Cancel
              </button>
              <button
                type="button"
                className={dangerButtonClass}
                onClick={() => void confirmDelete()}
                disabled={deleting}
              >
                <IconTrash />
                {deleting ? "Deleting…" : "Delete file"}
              </button>
            </div>
          </div>
        </Modal>
      ) : null}
    </>
  );
}
