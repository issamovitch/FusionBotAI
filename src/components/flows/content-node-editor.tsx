"use client";

/* eslint-disable @next/next/no-img-element -- flow media URLs are arbitrary agency-provided files; next/image cannot optimize them. */

import { useCallback, useEffect, useRef, useState } from "react";

import { FilesManager } from "@/components/chatbots/files-manager";
import {
  ButtonRow,
  type PickerProps,
} from "@/components/flows/button-editor";
import { InsertVariable, appendVariable } from "@/components/flows/variable-insert";
import {
  inputClass,
  labelClass,
  smallButtonClass,
} from "@/components/flows/ui";
import { Modal } from "@/components/ui/modal";
import {
  IconExternal,
  IconPlus,
  IconRefresh,
  IconTrash,
  IconX,
} from "@/components/ui/icons";
import {
  readCardConfig,
  readCarouselConfig,
  readEmbedConfig,
  readLinkConfig,
  readListConfig,
  readMediaConfig,
  readTypingDelayConfig,
  type CardConfig,
  type ListItemConfig,
} from "@/lib/flows/content-config";
import {
  DEFAULT_GIPHY_QUERY,
  type GiphyResult,
} from "@/lib/flows/giphy";
import {
  displayHost,
  isHttpUrl,
  safeMediaUrl,
  videoEmbed,
  type MediaNodeType,
} from "@/lib/flows/media";
import type {
  FlowButton,
  FlowOption,
  FlowStepSnapshot,
} from "@/lib/flows/types";

type Props = PickerProps & {
  step: FlowStepSnapshot;
  flows: FlowOption[];
  onChange: (step: FlowStepSnapshot) => void;
};

function updateConfig(
  step: FlowStepSnapshot,
  patch: Record<string, unknown>,
  onChange: (step: FlowStepSnapshot) => void,
) {
  onChange({ ...step, config: { ...step.config, ...patch } });
}

function MediaField({
  botId,
  kind,
  url,
  fileName,
  label,
  onChange,
}: {
  botId: string;
  kind: MediaNodeType;
  url: string;
  fileName?: string;
  label: string;
  onChange: (url: string, fileName: string) => void;
}) {
  const [pickerOpen, setPickerOpen] = useState(false);
  const safe = safeMediaUrl(url);

  return (
    <div className="space-y-1.5">
      <span className={labelClass}>{label}</span>

      <div className="flex items-stretch gap-1.5">
        <input
          value={url}
          onChange={(event) => onChange(event.target.value, "")}
          maxLength={2000}
          placeholder="https://example.com/file.pdf or insert a file"
          aria-label={`${label} URL`}
          className={`${inputClass} !py-1.5 text-[11px]`}
        />
        <button
          type="button"
          onClick={() => setPickerOpen(true)}
          className={`${smallButtonClass} shrink-0`}
          title="Insert a file from the file library"
        >
          <IconPlus />
          Insert file
        </button>
      </div>

      {fileName && url.startsWith("/uploads/") ? (
        <p className="truncate text-[10px] text-zinc-500" title={fileName}>
          Selected: {fileName}
        </p>
      ) : (
        <p className="text-[10px] text-zinc-400">
          Paste an http(s) URL or insert a file from the library.
        </p>
      )}

      {safe && kind === "image" ? (
        // A preview makes it obvious which image the visitor will see.
        <img
          src={safe}
          alt=""
          className="max-h-28 rounded-lg border border-zinc-200 object-contain"
        />
      ) : null}
      {safe && kind === "gif" ? (
        <img
          src={safe}
          alt=""
          className="max-h-28 rounded-lg border border-zinc-200 object-contain"
        />
      ) : null}
      {safe && kind === "video" ? (
        videoEmbed(safe) ? (
          <p className="text-[10px] text-zinc-500">
            YouTube/Vimeo video · embedded player
          </p>
        ) : (
          <video
            src={safe}
            controls
            className="max-h-28 rounded-lg border border-zinc-200"
          />
        )
      ) : null}
      {safe && kind === "audio" ? (
        <audio src={safe} controls className="w-full" />
      ) : null}

      {pickerOpen ? (
        <Modal
          onClose={() => setPickerOpen(false)}
          labelledBy="insert-file-title"
          widthClass="max-w-6xl"
        >
          <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-5 py-4">
            <div>
              <h3
                id="insert-file-title"
                className="text-sm font-semibold text-zinc-900"
              >
                Insert file
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Choose a file from the library, or upload a new one.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setPickerOpen(false)}
              aria-label="Close"
              title="Close"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-zinc-300 bg-white text-zinc-500 transition hover:bg-zinc-50 hover:text-zinc-800"
            >
              <IconX />
            </button>
          </div>
          <div className="max-h-[78vh] overflow-y-auto p-4 sm:p-5">
            <FilesManager
              botId={botId}
              initialKindFilter={kind}
              onInsert={(file) => {
                onChange(file.url, file.displayName);
                setPickerOpen(false);
              }}
            />
          </div>
        </Modal>
      ) : null}
    </div>
  );
}

function GifField({
  botId,
  url,
  fileName,
  onChange,
}: {
  botId: string;
  url: string;
  fileName?: string;
  onChange: (url: string, fileName: string) => void;
}) {
  const [query, setQuery] = useState(DEFAULT_GIPHY_QUERY);
  const [activeQuery, setActiveQuery] = useState(DEFAULT_GIPHY_QUERY);
  const [results, setResults] = useState<GiphyResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);
  const offsetRef = useRef(0);
  const loadingMoreRef = useRef(false);

  const fetchPage = useCallback(
    async (
      term: string,
      offset: number,
    ): Promise<{
      results: GiphyResult[];
      hasMore: boolean;
      nextOffset: number;
    }> => {
      const params = new URLSearchParams();
      const trimmed = term.trim();
      if (trimmed) params.set("q", trimmed);
      if (offset > 0) params.set("offset", String(offset));
      const suffix = params.toString();
      const response = await fetch(
        `/api/chatbots/${botId}/giphy${suffix ? `?${suffix}` : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        results?: GiphyResult[];
        hasMore?: boolean;
        nextOffset?: number;
        error?: string;
      };
      if (!response.ok) {
        throw new Error(data.error || "Could not search Giphy.");
      }
      const incoming = Array.isArray(data.results) ? data.results : [];
      const nextOffset =
        typeof data.nextOffset === "number" && Number.isFinite(data.nextOffset)
          ? data.nextOffset
          : offset + incoming.length;
      return {
        results: incoming,
        hasMore: Boolean(data.hasMore),
        nextOffset,
      };
    },
    [botId],
  );

  const search = useCallback(
    (term: string) => {
      const requestId = ++requestRef.current;
      setActiveQuery(term);
      setLoading(true);
      setLoadingMore(false);
      loadingMoreRef.current = false;
      setHasMore(false);
      setError(null);
      offsetRef.current = 0;
      void fetchPage(term, 0)
        .then((page) => {
          if (requestId !== requestRef.current) return;
          setResults(page.results);
          offsetRef.current = page.nextOffset;
          setHasMore(page.hasMore);
        })
        .catch((searchError: unknown) => {
          if (requestId !== requestRef.current) return;
          setResults([]);
          setError(
            searchError instanceof Error
              ? searchError.message
              : "Could not search Giphy.",
          );
        })
        .finally(() => {
          if (requestId === requestRef.current) setLoading(false);
        });
    },
    [fetchPage],
  );

  const loadMore = useCallback(() => {
    if (loading || loadingMoreRef.current || !hasMore) return;
    const requestId = requestRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setError(null);
    void fetchPage(activeQuery, offsetRef.current)
      .then((page) => {
        if (requestId !== requestRef.current) return;
        setResults((current) => {
          const seen = new Set(current.map((item) => item.id));
          const additions = page.results.filter((item) => !seen.has(item.id));
          return additions.length > 0 ? [...current, ...additions] : current;
        });
        offsetRef.current = page.nextOffset;
        setHasMore(page.hasMore);
      })
      .catch((moreError: unknown) => {
        if (requestId !== requestRef.current) return;
        setHasMore(false);
        setError(
          moreError instanceof Error
            ? moreError.message
            : "Could not load more GIFs.",
        );
      })
      .finally(() => {
        if (requestId === requestRef.current) {
          loadingMoreRef.current = false;
          setLoadingMore(false);
        }
      });
  }, [activeQuery, fetchPage, hasMore, loading]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      search(DEFAULT_GIPHY_QUERY);
    }, 0);
    return () => {
      window.clearTimeout(timer);
      requestRef.current += 1;
    };
  }, [search]);

  const safe = safeMediaUrl(url);

  return (
    <div className="space-y-1.5">
      <span className={labelClass}>GIF</span>

      <input
        value={url}
        onChange={(event) => onChange(event.target.value, "")}
        maxLength={2000}
        placeholder="Pick a GIF below or paste a GIF URL"
        aria-label="GIF URL"
        className={`${inputClass} !py-1.5 text-[11px]`}
      />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          search(query);
        }}
        className="flex items-center gap-1.5"
      >
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          maxLength={80}
          placeholder="Search Giphy GIFs"
          aria-label="Search Giphy GIFs"
          className={`${inputClass} !py-1.5 text-[11px]`}
        />
        <button
          type="submit"
          disabled={loading}
          className={`${smallButtonClass} shrink-0`}
        >
          {loading ? "Searching…" : "Search"}
        </button>
      </form>

      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] text-red-700">
          {error}
        </p>
      ) : null}

      <div
        onScroll={(event) => {
          const grid = event.currentTarget;
          if (grid.scrollHeight - grid.scrollTop - grid.clientHeight < 80) {
            loadMore();
          }
        }}
        className="grid max-h-56 grid-cols-2 gap-1.5 overflow-y-auto rounded-lg border border-zinc-200 bg-zinc-50 p-1.5"
      >
        {loading && results.length === 0 ? (
          <p className="col-span-2 py-4 text-center text-[10px] text-zinc-500">
            Loading GIFs…
          </p>
        ) : !loading && !error && results.length === 0 ? (
          <p className="col-span-2 py-4 text-center text-[10px] text-zinc-500">
            No GIFs found.
          </p>
        ) : (
          <>
            {results.map((result) => {
              const selected = url === result.url;
              return (
                <button
                  key={result.id}
                  type="button"
                  onClick={() => onChange(result.url, result.title)}
                  title={result.title}
                  aria-pressed={selected}
                  className={`overflow-hidden rounded-md border bg-white transition ${
                    selected
                      ? "border-brand-500 ring-2 ring-brand-500/30"
                      : "border-zinc-200 hover:border-brand-300"
                  }`}
                >
                  <img
                    src={result.previewUrl}
                    alt={result.title}
                    loading="lazy"
                    className="h-20 w-full object-cover"
                  />
                </button>
              );
            })}
            {loadingMore ? (
              <p className="col-span-2 py-2 text-center text-[10px] text-zinc-500">
                Loading more GIFs…
              </p>
            ) : !hasMore && results.length > 0 ? (
              <p className="col-span-2 py-2 text-center text-[10px] text-zinc-400">
                No more GIFs.
              </p>
            ) : null}
          </>
        )}
      </div>

      <p className="text-[10px] text-zinc-400">
        Powered by Giphy. Click a GIF to use it.
      </p>

      {fileName ? (
        <p className="truncate text-[10px] text-zinc-500" title={fileName}>
          Selected: {fileName}
        </p>
      ) : null}

      {safe ? (
        <img
          src={safe}
          alt=""
          className="max-h-28 rounded-lg border border-zinc-200 object-contain"
        />
      ) : null}
    </div>
  );
}

function GifNodeEditor({
  step,
  onChange,
  ...picker
}: {
  step: FlowStepSnapshot;
  onChange: (step: FlowStepSnapshot) => void;
} & PickerProps) {
  const config = readMediaConfig(step.config);

  return (
    <div className="space-y-3">
      <GifField
        botId={picker.botId}
        url={config.url}
        fileName={config.fileName}
        onChange={(url, fileName) =>
          updateConfig(step, { source: "url", url, fileName }, onChange)
        }
      />

      <label className="block">
        <span className={labelClass}>Caption (optional)</span>
        <textarea
          value={config.caption}
          onChange={(event) =>
            updateConfig(step, { caption: event.target.value }, onChange)
          }
          rows={2}
          maxLength={1000}
          placeholder="Shown under the GIF. Variables look like {first_name}."
          className={`${inputClass} resize-y`}
        />
      </label>

      <InsertVariable
        {...picker}
        onInsert={(key) =>
          updateConfig(
            step,
            { caption: appendVariable(config.caption, key) },
            onChange,
          )
        }
      />
    </div>
  );
}

function MediaNodeEditor({
  step,
  onChange,
  ...picker
}: {
  step: FlowStepSnapshot;
  onChange: (step: FlowStepSnapshot) => void;
} & PickerProps) {
  const kind = step.type as MediaNodeType;
  const config = readMediaConfig(step.config);

  if (kind === "gif") {
    return <GifNodeEditor step={step} onChange={onChange} {...picker} />;
  }

  return (
    <div className="space-y-3">
      <MediaField
        botId={picker.botId}
        kind={kind}
        url={config.url}
        fileName={config.fileName}
        label={kind === "file" ? "File" : kind}
        onChange={(url, fileName) =>
          updateConfig(
            step,
            {
              source: url.startsWith("/uploads/") ? "upload" : "url",
              url,
              fileName,
            },
            onChange,
          )
        }
      />

      <label className="block">
        <span className={labelClass}>Caption (optional)</span>
        <textarea
          value={config.caption}
          onChange={(event) =>
            updateConfig(step, { caption: event.target.value }, onChange)
          }
          rows={2}
          maxLength={1000}
          placeholder="Shown under the file. Variables look like {first_name}."
          className={`${inputClass} resize-y`}
        />
      </label>

      <InsertVariable
        {...picker}
        onInsert={(key) =>
          updateConfig(
            step,
            { caption: appendVariable(config.caption, key) },
            onChange,
          )
        }
      />
    </div>
  );
}

function LinkNodeEditor({
  botId,
  step,
  onChange,
}: {
  botId: string;
  step: FlowStepSnapshot;
  onChange: (step: FlowStepSnapshot) => void;
}) {
  const config = readLinkConfig(step.config);
  const [fetching, setFetching] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function fetchPreview(refresh: boolean) {
    if (!config.url.trim()) {
      setError("Enter a link first.");
      return;
    }
    setError(null);
    setFetching(true);
    try {
      const response = await fetch(
        `/api/chatbots/${botId}/link-preview?url=${encodeURIComponent(
          config.url.trim(),
        )}${refresh ? "&refresh=1" : ""}`,
        { cache: "no-store" },
      );
      const data = (await response.json().catch(() => ({}))) as {
        preview?: {
          title?: string;
          description?: string;
          imageUrl?: string;
        };
        error?: string;
      };
      if (!response.ok || !data.preview) {
        throw new Error(data.error || "Could not load a preview.");
      }
      updateConfig(
        step,
        {
          title: data.preview.title || config.title,
          description: data.preview.description || config.description,
          imageUrl: data.preview.imageUrl || config.imageUrl,
        },
        onChange,
      );
    } catch (previewError) {
      setError(
        previewError instanceof Error
          ? previewError.message
          : "Could not load a preview.",
      );
    } finally {
      setFetching(false);
    }
  }

  const safeImage = safeMediaUrl(config.imageUrl);

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>Link URL</span>
        <input
          value={config.url}
          onChange={(event) =>
            updateConfig(step, { url: event.target.value }, onChange)
          }
          maxLength={2000}
          placeholder="https://example.com/article"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          className={smallButtonClass}
          disabled={fetching || !isHttpUrl(config.url)}
          onClick={() => void fetchPreview(false)}
        >
          <IconRefresh />
          {fetching ? "Loading…" : "Fetch preview"}
        </button>
        <button
          type="button"
          className={smallButtonClass}
          disabled={fetching || !isHttpUrl(config.url)}
          onClick={() => void fetchPreview(true)}
        >
          Refresh cache
        </button>
      </div>

      {error ? (
        <p className="rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[10px] text-red-700">
          {error}
        </p>
      ) : null}

      <label className="block">
        <span className={labelClass}>Text (optional)</span>
        <textarea
          value={config.text}
          onChange={(event) =>
            updateConfig(step, { text: event.target.value }, onChange)
          }
          rows={2}
          maxLength={1000}
          placeholder="A short line above the link card."
          className={`${inputClass} resize-y`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Title</span>
        <input
          value={config.title}
          onChange={(event) =>
            updateConfig(step, { title: event.target.value }, onChange)
          }
          maxLength={200}
          placeholder="Preview title"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Description</span>
        <textarea
          value={config.description}
          onChange={(event) =>
            updateConfig(step, { description: event.target.value }, onChange)
          }
          rows={2}
          maxLength={500}
          placeholder="Preview description"
          className={`${inputClass} resize-y`}
        />
      </label>

      <MediaField
        botId={botId}
        kind="image"
        label="Preview image (optional)"
        url={config.imageUrl}
        onChange={(imageUrl) =>
          updateConfig(step, { imageUrl }, onChange)
        }
      />

      {safeImage || config.title ? (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {safeImage ? (
            <img
              src={safeImage}
              alt=""
              className="max-h-32 w-full object-cover"
            />
          ) : null}
          <div className="space-y-0.5 px-2.5 py-2">
            <p className="line-clamp-1 text-xs font-semibold text-zinc-800">
              {config.title || "Preview title"}
            </p>
            {config.description ? (
              <p className="line-clamp-2 text-[10px] leading-4 text-zinc-500">
                {config.description}
              </p>
            ) : null}
            <p className="flex items-center gap-1 text-[10px] text-zinc-400">
              <IconExternal />
              {displayHost(config.url || "")}
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function ButtonsEditor({
  buttons,
  setButtons,
  flows,
  picker,
  addLabel = "Add button",
  emptyLabel,
}: {
  buttons: FlowButton[];
  setButtons: (buttons: FlowButton[]) => void;
  flows: FlowOption[];
  picker: PickerProps;
  addLabel?: string;
  emptyLabel?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className={labelClass}>Buttons</span>
        <button
          type="button"
          className={smallButtonClass}
          onClick={() =>
            setButtons([
              ...buttons,
              { label: "Continue", action: { type: "url", url: "" } },
            ])
          }
        >
          <IconPlus />
          {addLabel}
        </button>
      </div>

      <ul className="space-y-2">
        {buttons.map((button, index) => (
          <ButtonRow
            key={index}
            {...picker}
            button={button}
            index={index}
            flows={flows}
            onChange={(next) =>
              setButtons(
                buttons.map((entry, i) => (i === index ? next : entry)),
              )
            }
            onRemove={() =>
              setButtons(buttons.filter((_entry, i) => i !== index))
            }
          />
        ))}
      </ul>

      {buttons.length === 0 && emptyLabel ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-center text-[10px] text-zinc-500">
          {emptyLabel}
        </p>
      ) : null}
    </div>
  );
}

function CardFields({
  card,
  index,
  flows,
  picker,
  onChange,
  onRemove,
  prefix,
}: {
  card: CardConfig;
  index: number;
  flows: FlowOption[];
  picker: PickerProps;
  onChange: (card: CardConfig) => void;
  onRemove?: () => void;
  prefix: string;
}) {
  return (
    <div className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-2">
      <div className="flex items-center gap-1">
        <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">
          {prefix} {index + 1}
        </span>
        {onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            title="Remove card"
            className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
          >
            <IconTrash />
          </button>
        ) : null}
      </div>

      <MediaField
        botId={picker.botId}
        kind="image"
        label="Image (optional)"
        url={card.imageUrl}
        onChange={(imageUrl) => onChange({ ...card, imageUrl })}
      />

      <input
        value={card.title}
        onChange={(event) => onChange({ ...card, title: event.target.value })}
        maxLength={120}
        placeholder="Card title"
        aria-label={`${prefix} title`}
        className={`${inputClass} !py-1.5 text-xs`}
      />

      <textarea
        value={card.text}
        onChange={(event) => onChange({ ...card, text: event.target.value })}
        rows={2}
        maxLength={1000}
        placeholder="Card text"
        aria-label={`${prefix} text`}
        className={`${inputClass} resize-y`}
      />

      <ButtonsEditor
        buttons={card.buttons}
        setButtons={(buttons) => onChange({ ...card, buttons })}
        flows={flows}
        picker={picker}
        addLabel="Button"
        emptyLabel="Cards can also be informational; add a button if it should do something."
      />
    </div>
  );
}

function CardNodeEditor({
  step,
  flows,
  onChange,
  ...picker
}: {
  step: FlowStepSnapshot;
  flows: FlowOption[];
  onChange: (step: FlowStepSnapshot) => void;
} & PickerProps) {
  const card = readCardConfig(step.config);
  return (
    <CardFields
      card={card}
      index={0}
      prefix="Card"
      flows={flows}
      picker={picker}
      onChange={(next) =>
        updateConfig(step, next as unknown as Record<string, unknown>, onChange)
      }
    />
  );
}

function newCard(): CardConfig {
  return { imageUrl: "", title: "New card", text: "", buttons: [] };
}

function CarouselNodeEditor({
  step,
  flows,
  onChange,
  ...picker
}: {
  step: FlowStepSnapshot;
  flows: FlowOption[];
  onChange: (step: FlowStepSnapshot) => void;
} & PickerProps) {
  const cards = readCarouselConfig(step.config).cards;

  function setCards(next: CardConfig[]) {
    updateConfig(step, { cards: next }, onChange);
  }

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className={labelClass}>Cards</span>
        <button
          type="button"
          className={smallButtonClass}
          onClick={() => setCards([...cards, newCard()])}
          disabled={cards.length >= 10}
        >
          <IconPlus />
          Add card
        </button>
      </div>

      {cards.map((card, index) => (
        <CardFields
          key={index}
          card={card}
          index={index}
          prefix="Card"
          flows={flows}
          picker={picker}
          onChange={(next) =>
            setCards(cards.map((entry, i) => (i === index ? next : entry)))
          }
          onRemove={() => setCards(cards.filter((_entry, i) => i !== index))}
        />
      ))}

      {cards.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-center text-[10px] text-zinc-500">
          Add at least one card.
        </p>
      ) : null}
    </div>
  );
}

function newListItem(): ListItemConfig {
  return { title: "New item", text: "", imageUrl: "" };
}

function ListNodeEditor({
  botId,
  step,
  onChange,
}: {
  botId: string;
  step: FlowStepSnapshot;
  onChange: (step: FlowStepSnapshot) => void;
}) {
  const config = readListConfig(step.config);

  function setItems(items: ListItemConfig[]) {
    updateConfig(step, { items }, onChange);
  }

  return (
    <div className="space-y-3">
      <label className="block">
        <span className={labelClass}>Header (optional)</span>
        <input
          value={config.header}
          onChange={(event) =>
            updateConfig(step, { header: event.target.value }, onChange)
          }
          maxLength={200}
          placeholder="Header shown above the list"
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <label className="block">
        <span className={labelClass}>Text (optional)</span>
        <textarea
          value={config.text}
          onChange={(event) =>
            updateConfig(step, { text: event.target.value }, onChange)
          }
          rows={2}
          maxLength={1000}
          placeholder="A short line above the items."
          className={`${inputClass} resize-y`}
        />
      </label>

      <div className="flex items-center justify-between">
        <span className={labelClass}>Items</span>
        <button
          type="button"
          className={smallButtonClass}
          onClick={() => setItems([...config.items, newListItem()])}
          disabled={config.items.length >= 10}
        >
          <IconPlus />
          Add item
        </button>
      </div>

      <ul className="space-y-2">
        {config.items.map((item, index) => (
          <li
            key={index}
            className="space-y-2 rounded-xl border border-zinc-200 bg-zinc-50/60 p-2"
          >
            <div className="flex items-center gap-1">
              <span className="text-[10px] font-bold uppercase tracking-wide text-zinc-500">
                Item {index + 1}
              </span>
              <button
                type="button"
                onClick={() =>
                  setItems(config.items.filter((_entry, i) => i !== index))
                }
                title="Remove item"
                className="ml-auto rounded p-1 text-zinc-400 transition hover:bg-red-50 hover:text-red-600"
              >
                <IconTrash />
              </button>
            </div>

            <input
              value={item.title}
              onChange={(event) =>
                setItems(
                  config.items.map((entry, i) =>
                    i === index
                      ? { ...entry, title: event.target.value }
                      : entry,
                  ),
                )
              }
              maxLength={120}
              placeholder="Item title"
              aria-label={`Item ${index + 1} title`}
              className={`${inputClass} !py-1.5 text-xs`}
            />

            <textarea
              value={item.text}
              onChange={(event) =>
                setItems(
                  config.items.map((entry, i) =>
                    i === index
                      ? { ...entry, text: event.target.value }
                      : entry,
                  ),
                )
              }
              rows={2}
              maxLength={500}
              placeholder="Item text"
              aria-label={`Item ${index + 1} text`}
              className={`${inputClass} resize-y`}
            />

            <MediaField
              botId={botId}
              kind="image"
              label="Image (optional)"
              url={item.imageUrl}
              onChange={(imageUrl) =>
                setItems(
                  config.items.map((entry, i) =>
                    i === index ? { ...entry, imageUrl } : entry,
                  ),
                )
              }
            />
          </li>
        ))}
      </ul>

      {config.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-center text-[10px] text-zinc-500">
          Add at least one item.
        </p>
      ) : null}
    </div>
  );
}

function EmbedNodeEditor({
  step,
  onChange,
}: {
  step: FlowStepSnapshot;
  onChange: (step: FlowStepSnapshot) => void;
}) {
  const config = readEmbedConfig(step.config);

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-1.5">
        {(["url", "html"] as const).map((mode) => (
          <button
            key={mode}
            type="button"
            onClick={() => updateConfig(step, { mode }, onChange)}
            className={`rounded-lg border px-2 py-1.5 text-[11px] font-semibold transition ${
              config.mode === mode
                ? "border-brand-500 bg-brand-50 text-brand-700"
                : "border-zinc-300 bg-white text-zinc-600 hover:bg-zinc-50"
            }`}
          >
            {mode === "url" ? "Iframe URL" : "Custom HTML"}
          </button>
        ))}
      </div>

      {config.mode === "url" ? (
        <label className="block">
          <span className={labelClass}>Page URL</span>
          <input
            value={config.url}
            onChange={(event) =>
              updateConfig(step, { url: event.target.value }, onChange)
            }
            maxLength={2000}
            placeholder="https://example.com/embed"
            className={`${inputClass} !py-1.5 text-xs`}
          />
        </label>
      ) : (
        <label className="block">
          <span className={labelClass}>HTML</span>
          <textarea
            value={config.html}
            onChange={(event) =>
              updateConfig(step, { html: event.target.value }, onChange)
            }
            rows={7}
            maxLength={20000}
            placeholder="<div>Your HTML</div>"
            className={`${inputClass} resize-y font-mono text-[11px]`}
          />
        </label>
      )}

      <label className="block">
        <span className={labelClass}>Height (pixels)</span>
        <input
          type="number"
          min={120}
          max={800}
          step={10}
          value={config.height}
          onChange={(event) =>
            updateConfig(
              step,
              { height: Number(event.target.value) || 320 },
              onChange,
            )
          }
          className={`${inputClass} !py-1.5 text-xs`}
        />
      </label>

      <p className="rounded-lg border border-amber-200 bg-amber-50 px-2.5 py-2 text-[10px] leading-4 text-amber-800">
        Embeds run in a sandboxed frame. Pages that refuse to be embedded stay
        blank; custom HTML cannot read this site or the chat.
      </p>
    </div>
  );
}

function TypingDelayNodeEditor({
  step,
  onChange,
}: {
  step: FlowStepSnapshot;
  onChange: (step: FlowStepSnapshot) => void;
}) {
  const config = readTypingDelayConfig(step.config);

  return (
    <div className="space-y-2">
      <label className="block">
        <span className={labelClass}>Delay before the next message</span>
        <div className="flex items-center gap-2">
          <input
            type="number"
            min={0.5}
            max={10}
            step={0.5}
            value={config.seconds}
            onChange={(event) =>
              updateConfig(
                step,
                { seconds: Number(event.target.value) || 1.5 },
                onChange,
              )
            }
            className={`${inputClass} !py-1.5 !w-24 text-xs`}
          />
          <span className="text-[11px] text-zinc-500">seconds</span>
        </div>
      </label>

      <p className="text-[10px] leading-4 text-zinc-500">
        The visitor sees the typing indicator while the flow waits. A whole
        visitor message never waits more than 15 seconds.
      </p>
    </div>
  );
}

export function ContentNodeEditor(props: Props) {
  const { step, flows, onChange } = props;
  const picker: PickerProps = {
    botId: props.botId,
    flowVariables: props.flowVariables,
    onCreateFlowVariable: props.onCreateFlowVariable,
    onVariableCreated: props.onVariableCreated,
  };

  if (
    step.type === "image" ||
    step.type === "gif" ||
    step.type === "video" ||
    step.type === "audio" ||
    step.type === "file"
  ) {
    return (
      <MediaNodeEditor step={step} onChange={onChange} {...picker} />
    );
  }
  if (step.type === "link") {
    return (
      <LinkNodeEditor
        botId={picker.botId}
        step={step}
        onChange={onChange}
      />
    );
  }
  if (step.type === "card") {
    return (
      <CardNodeEditor
        step={step}
        flows={flows}
        onChange={onChange}
        {...picker}
      />
    );
  }
  if (step.type === "carousel") {
    return (
      <CarouselNodeEditor
        step={step}
        flows={flows}
        onChange={onChange}
        {...picker}
      />
    );
  }
  if (step.type === "list") {
    return <ListNodeEditor botId={picker.botId} step={step} onChange={onChange} />;
  }
  if (step.type === "embed") {
    return <EmbedNodeEditor step={step} onChange={onChange} />;
  }
  if (step.type === "typing_delay") {
    return <TypingDelayNodeEditor step={step} onChange={onChange} />;
  }

  return null;
}
