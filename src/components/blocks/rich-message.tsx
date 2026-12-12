"use client";

import { useEffect, useMemo, useState } from "react";

import { IconExternal } from "@/components/ui/icons";
import { ChatMarkdown } from "@/components/widget/chat-markdown";
import {
  isHttpUrl,
  parseBlocks,
  type BlockButton,
  type CardBlock,
  type WorkflowBlock,
} from "@/lib/blocks/schema";

export type RichMessageActions = {
  /** Send a button / quick-reply label back as the visitor's message. */
  onSendReply?: (text: string) => void;
  /** Start another published workflow. */
  onRunWorkflow?: (workflowId: string) => void;
};

type RichMessageProps = RichMessageActions & {
  /** Raw `Message.parts` value from the API or database. */
  blocks: unknown;
  /** Plain text fallback for old messages. */
  text?: string;
  /** Bot colour used for buttons and accents. */
  accent?: string;
  /** New messages animate through typing delays; history renders instantly. */
  live?: boolean;
};

const formatEuro = (value: number) =>
  new Intl.NumberFormat("en-IE", {
    style: "currency",
    currency: "EUR",
  }).format(value);

function formatBytes(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

function TypingDots({ className = "" }: { className?: string }) {
  return (
    <span
      className={`inline-flex items-center gap-1 py-1 ${className}`}
      aria-label="Typing"
    >
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.2s]" />
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400 [animation-delay:-0.1s]" />
      <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-zinc-400" />
    </span>
  );
}

/** Turns YouTube/Vimeo page URLs into their embeddable player URLs. */
function videoEmbedUrl(raw: string): string | null {
  if (!isHttpUrl(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./i, "").toLowerCase();

  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return id ? `https://www.youtube.com/embed/${id}` : null;
  }

  if (host === "youtube.com" || host.endsWith(".youtube.com")) {
    if (url.pathname === "/watch") {
      const id = url.searchParams.get("v");
      return id ? `https://www.youtube.com/embed/${id}` : null;
    }
    const parts = url.pathname.split("/").filter(Boolean);
    if ((parts[0] === "shorts" || parts[0] === "embed") && parts[1]) {
      return `https://www.youtube.com/embed/${parts[1]}`;
    }
    return null;
  }

  if (host === "vimeo.com" || host.endsWith(".vimeo.com")) {
    const id = url.pathname.split("/").filter(Boolean)[0];
    return id && /^\d+$/.test(id)
      ? `https://player.vimeo.com/video/${id}`
      : null;
  }

  return null;
}

function mapUrl(block: Extract<WorkflowBlock, { type: "map" }>): string {
  if (block.latitude !== undefined && block.longitude !== undefined) {
    const delta = 0.01;
    const bbox = [
      block.longitude - delta,
      block.latitude - delta,
      block.longitude + delta,
      block.latitude + delta,
    ].join("%2C");
    return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${block.latitude}%2C${block.longitude}`;
  }
  return `https://maps.google.com/maps?q=${encodeURIComponent(
    block.address ?? "",
  )}&output=embed`;
}

function mapLink(block: Extract<WorkflowBlock, { type: "map" }>): string {
  if (block.latitude !== undefined && block.longitude !== undefined) {
    return `https://www.openstreetmap.org/?mlat=${block.latitude}&mlon=${block.longitude}#map=${block.zoom ?? 15}/${block.latitude}/${block.longitude}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
    block.address ?? "",
  )}`;
}

export function RichMessage({
  blocks,
  text,
  accent = "#6366f1",
  live = false,
  onSendReply,
  onRunWorkflow,
}: RichMessageProps) {
  const parsed = useMemo(() => parseBlocks(blocks), [blocks]);
  const [visible, setVisible] = useState(() =>
    live ? 0 : parsed.length,
  );

  // A new message (live) plays its typing delays; history is instant.
  useEffect(() => {
    if (!live || visible >= parsed.length) return;

    const next = parsed[visible];
    const delay = next.type === "typing_delay" ? next.delayMs : 0;
    const timer = window.setTimeout(
      () => setVisible((count) => count + 1),
      delay,
    );
    return () => window.clearTimeout(timer);
  }, [live, parsed, visible]);

  // A live message that gets updated in place (e.g. a link preview fetched in
  // the background) is no longer live: show every block immediately.
  const shown = live ? Math.min(visible, parsed.length) : parsed.length;
  const typing =
    live && shown < parsed.length && parsed[shown]?.type === "typing_delay";

  if (parsed.length === 0) {
    return text ? <ChatMarkdown text={text} /> : null;
  }

  const actions = { onSendReply, onRunWorkflow, accent };

  return (
    <div className="space-y-2.5">
      {parsed.slice(0, shown).map((block, index) => (
        <BlockView
          key={`${index}:${block.type}`}
          block={block}
          actions={actions}
        />
      ))}
      {typing && <TypingDots />}
    </div>
  );
}

type BlockActions = RichMessageActions & { accent: string };

function ButtonView({
  button,
  actions,
}: {
  button: BlockButton;
  actions: BlockActions;
}) {
  const className =
    "inline-flex max-w-full items-center justify-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition hover:bg-zinc-50 disabled:opacity-60";
  const style = {
    borderColor: actions.accent,
    color: actions.accent,
  } as const;

  if (button.action === "url" && button.url && isHttpUrl(button.url)) {
    return (
      <a
        href={button.url}
        target="_blank"
        rel="noreferrer noopener"
        className={`${className} no-underline`}
        style={style}
      >
        <span className="truncate">{button.label}</span>
        <IconExternal />
      </a>
    );
  }

  return (
    <button
      type="button"
      className={className}
      style={style}
      onClick={() => {
        if (button.action === "workflow" && button.workflowId) {
          actions.onRunWorkflow?.(button.workflowId);
        } else if (button.action === "reply") {
          actions.onSendReply?.(button.value || button.label);
        }
      }}
    >
      <span className="truncate">{button.label}</span>
    </button>
  );
}

function ButtonList({
  buttons,
  actions,
}: {
  buttons: BlockButton[] | undefined;
  actions: BlockActions;
}) {
  if (!buttons?.length) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {buttons.map((button, index) => (
        <ButtonView
          key={`${button.label}:${index}`}
          button={button}
          actions={actions}
        />
      ))}
    </div>
  );
}

function CardView({
  card,
  actions,
}: {
  card: CardBlock;
  actions: BlockActions;
}) {
  return (
    <div className="w-full overflow-hidden rounded-xl border border-zinc-200 bg-white">
      {card.imageUrl && isHttpUrl(card.imageUrl) && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={card.imageUrl}
          alt=""
          loading="lazy"
          className="h-36 w-full object-cover"
        />
      )}
      <div className="space-y-2 p-3">
        <div>
          <p className="text-sm font-semibold leading-snug text-zinc-900">
            {card.title}
          </p>
          {card.subtitle && (
            <p className="text-xs text-zinc-500">{card.subtitle}</p>
          )}
        </div>
        {card.text && (
          <div className="text-sm text-zinc-600">
            <ChatMarkdown text={card.text} />
          </div>
        )}
        {card.url && isHttpUrl(card.url) && (
          <a
            href={card.url}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-xs font-semibold no-underline"
            style={{ color: actions.accent }}
          >
            Open
            <IconExternal />
          </a>
        )}
        <ButtonList buttons={card.buttons} actions={actions} />
      </div>
    </div>
  );
}

function QuickReplies({
  replies,
  actions,
}: {
  replies: string[];
  actions: BlockActions;
}) {
  const [hidden, setHidden] = useState(false);
  if (hidden || !actions.onSendReply) return null;

  return (
    <div className="flex flex-wrap gap-2">
      {replies.map((reply) => (
        <button
          key={reply}
          type="button"
          onClick={() => {
            actions.onSendReply?.(reply);
            setHidden(true);
          }}
          className="rounded-full border px-3 py-1.5 text-xs font-medium transition hover:bg-zinc-50"
          style={{
            borderColor: `${actions.accent}66`,
            color: actions.accent,
          }}
        >
          {reply}
        </button>
      ))}
    </div>
  );
}

function BlockView({
  block,
  actions,
}: {
  block: WorkflowBlock;
  actions: BlockActions;
}) {
  switch (block.type) {
    case "typing_delay":
      return null;

    case "text":
      return <ChatMarkdown text={block.text} />;

    case "image":
    case "gif":
      return (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={block.url}
          alt={block.alt ?? ""}
          loading="lazy"
          className="max-h-64 w-full rounded-lg object-cover"
        />
      );

    case "video": {
      const embed = videoEmbedUrl(block.url);
      return (
        <div className="space-y-1">
          {embed ? (
            <div className="aspect-video w-full overflow-hidden rounded-lg bg-zinc-900">
              <iframe
                src={embed}
                title={block.caption ?? "Video"}
                className="h-full w-full"
                sandbox="allow-scripts allow-same-origin allow-presentation allow-popups"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                loading="lazy"
              />
            </div>
          ) : (
            <video
              src={block.url}
              controls
              preload="metadata"
              className="w-full rounded-lg bg-zinc-900"
            />
          )}
          {block.caption && (
            <p className="text-xs text-zinc-500">{block.caption}</p>
          )}
        </div>
      );
    }

    case "audio":
      return (
        <div className="space-y-1">
          {block.title && (
            <p className="text-xs font-medium text-zinc-600">{block.title}</p>
          )}
          <audio src={block.url} controls preload="metadata" className="w-full" />
        </div>
      );

    case "file":
      return (
        <a
          href={block.url}
          target="_blank"
          rel="noreferrer noopener"
          className="flex items-center gap-2.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-sm text-zinc-700 no-underline transition hover:bg-zinc-50"
        >
          <span
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-xs font-bold text-white"
            style={{ backgroundColor: actions.accent }}
          >
            ↓
          </span>
          <span className="min-w-0">
            <span className="block truncate font-medium">{block.name}</span>
            {block.size !== undefined && (
              <span className="block text-[11px] text-zinc-500">
                {formatBytes(block.size)}
              </span>
            )}
          </span>
        </a>
      );

    case "link": {
      let host = block.url;
      try {
        host = new URL(block.url).hostname.replace(/^www\./i, "");
      } catch {
        /* keep the URL */
      }
      return (
        <a
          href={block.url}
          target="_blank"
          rel="noreferrer noopener"
          className="block overflow-hidden rounded-xl border border-zinc-200 bg-white no-underline transition hover:bg-zinc-50"
        >
          {block.imageUrl && isHttpUrl(block.imageUrl) && (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={block.imageUrl}
              alt=""
              loading="lazy"
              className="h-36 w-full object-cover"
            />
          )}
          <div className="space-y-1 p-3">
            <p className="text-[11px] uppercase tracking-wide text-zinc-400">
              {host}
            </p>
            <p className="line-clamp-2 text-sm font-semibold leading-snug text-zinc-900">
              {block.title || block.url}
            </p>
            {block.description && (
              <p className="line-clamp-2 text-xs leading-relaxed text-zinc-500">
                {block.description}
              </p>
            )}
          </div>
        </a>
      );
    }

    case "buttons":
      return (
        <div className="space-y-2">
          {block.text && <ChatMarkdown text={block.text} />}
          <ButtonList buttons={block.buttons} actions={actions} />
        </div>
      );

    case "quick_replies":
      return (
        <div className="space-y-2">
          {block.text && <ChatMarkdown text={block.text} />}
          <QuickReplies replies={block.replies} actions={actions} />
        </div>
      );

    case "card":
      return <CardView card={block.card} actions={actions} />;

    case "carousel":
      return (
        <div className="-mx-1 flex snap-x snap-mandatory gap-2 overflow-x-auto px-1 pb-1">
          {block.cards.map((card, index) => (
            <div
              key={`${card.title}:${index}`}
              className="w-[240px] shrink-0 snap-start"
            >
              <CardView card={card} actions={actions} />
            </div>
          ))}
        </div>
      );

    case "list":
      return (
        <div className="space-y-2">
          {block.text && <ChatMarkdown text={block.text} />}
          <div className="divide-y divide-zinc-100 overflow-hidden rounded-lg border border-zinc-200 bg-white">
            {block.items.map((item) => {
              const content = (
                <>
                  <span className="block text-sm font-medium text-zinc-800">
                    {item.title}
                  </span>
                  {item.description && (
                    <span className="mt-0.5 block text-xs text-zinc-500">
                      {item.description}
                    </span>
                  )}
                </>
              );
              return item.url && isHttpUrl(item.url) ? (
                <a
                  key={item.title}
                  href={item.url}
                  target="_blank"
                  rel="noreferrer noopener"
                  className="flex items-center justify-between gap-2 px-3 py-2.5 no-underline transition hover:bg-zinc-50"
                >
                  <span className="min-w-0">{content}</span>
                  <IconExternal />
                </a>
              ) : (
                <button
                  key={item.title}
                  type="button"
                  onClick={() =>
                    actions.onSendReply?.(item.value || item.title)
                  }
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-zinc-50"
                >
                  <span className="min-w-0">{content}</span>
                  <span
                    className="text-xs font-semibold"
                    style={{ color: actions.accent }}
                  >
                    →
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      );

    case "product_card":
      return (
        <div className="overflow-hidden rounded-xl border border-zinc-200 bg-white">
          <div className="flex gap-3 p-3">
            {block.imageUrl && isHttpUrl(block.imageUrl) && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={block.imageUrl}
                alt=""
                loading="lazy"
                className="h-20 w-20 shrink-0 rounded-lg object-cover"
              />
            )}
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-sm font-semibold text-zinc-900">{block.name}</p>
              {block.description && (
                <p className="line-clamp-2 text-xs text-zinc-500">
                  {block.description}
                </p>
              )}
              <p className="text-sm font-bold text-zinc-900">
                {formatEuro(block.price)}
              </p>
            </div>
          </div>
          <div className="border-t border-zinc-100 p-3">
            {block.url && isHttpUrl(block.url) ? (
              <a
                href={block.url}
                target="_blank"
                rel="noreferrer noopener"
                className="flex w-full items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold text-white no-underline"
                style={{ backgroundColor: actions.accent }}
              >
                {block.buyLabel || "Buy now"}
              </a>
            ) : (
              <button
                type="button"
                onClick={() =>
                  actions.onSendReply?.(`Buy ${block.name}`)
                }
                className="flex w-full items-center justify-center rounded-lg px-3 py-2 text-sm font-semibold text-white"
                style={{ backgroundColor: actions.accent }}
              >
                {block.buyLabel || "Buy now"}
              </button>
            )}
          </div>
        </div>
      );

    case "map":
      return (
        <div className="space-y-1.5">
          {block.label && (
            <p className="text-xs font-medium text-zinc-600">{block.label}</p>
          )}
          <div className="h-48 w-full overflow-hidden rounded-lg border border-zinc-200 bg-zinc-100">
            <iframe
              src={mapUrl(block)}
              title={block.label || "Map"}
              className="h-full w-full"
              sandbox="allow-scripts allow-same-origin allow-popups"
              loading="lazy"
              referrerPolicy="no-referrer-when-downgrade"
            />
          </div>
          <a
            href={mapLink(block)}
            target="_blank"
            rel="noreferrer noopener"
            className="inline-flex items-center gap-1 text-xs font-semibold no-underline"
            style={{ color: actions.accent }}
          >
            Open in maps
            <IconExternal />
          </a>
        </div>
      );

    case "embed":
      return (
        <div
          className="w-full overflow-hidden rounded-lg border border-zinc-200 bg-white"
          style={{ height: block.height ?? 320 }}
        >
          {block.html ? (
            <iframe
              srcDoc={block.html}
              title={block.title || "Embedded content"}
              className="h-full w-full"
              sandbox=""
            />
          ) : (
            <iframe
              src={block.url}
              title={block.title || "Embedded content"}
              className="h-full w-full"
              sandbox="allow-scripts allow-same-origin allow-popups allow-forms allow-presentation"
              loading="lazy"
            />
          )}
        </div>
      );

    default:
      return null;
  }
}
