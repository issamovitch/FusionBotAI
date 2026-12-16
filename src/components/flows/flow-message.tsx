"use client";

/* eslint-disable @next/next/no-img-element -- flow media URLs are arbitrary agency-provided files; next/image cannot optimize them. */

import { AudioPlayer } from "@/components/flows/audio-player";
import { formatFileSize } from "@/lib/flows/files";
import {
  displayHost,
  safeEmbedUrl,
  safeMediaUrl,
  videoEmbed,
} from "@/lib/flows/media";
import type {
  MessagePayload,
  PayloadButton,
  PayloadCard,
  PayloadListItem,
} from "@/lib/flows/message-payload";
import { parseMessagePayload } from "@/lib/flows/message-payload";

function ButtonGroup({
  buttons,
  accent,
  interactive,
  onAction,
  quick = false,
}: {
  buttons: PayloadButton[];
  accent?: string;
  interactive: boolean;
  onAction?: (button: PayloadButton) => void;
  quick?: boolean;
}) {
  if (buttons.length === 0) return null;

  return (
    <div
      className={
        quick ? "flex flex-wrap gap-1.5" : "flex flex-col gap-1.5"
      }
    >
      {buttons.map((button, index) => (
        <button
          key={`${button.label}-${index}`}
          type="button"
          disabled={!interactive}
          onClick={() => onAction?.(button)}
          // The widget styles `.fb-quick-reply` from the theme; dashboard
          // previews (contact page, test chat) pass the accent directly.
          style={
            quick && accent
              ? { borderColor: accent, color: accent }
              : undefined
          }
          className={
            quick
              ? "fb-quick-reply rounded-full border bg-white px-2.5 py-1 text-[11px] font-semibold transition enabled:hover:bg-zinc-50 disabled:cursor-default"
              : "fb-button w-full rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-center text-[11px] font-semibold text-zinc-700 transition enabled:hover:bg-zinc-50 disabled:cursor-default"
          }
        >
          {button.label}
        </button>
      ))}
    </div>
  );
}

function Caption({ text }: { text: string }) {
  if (!text) return null;
  return (
    <p className="fb-caption text-[11px] leading-4 text-zinc-600">{text}</p>
  );
}

function CardBody({
  card,
  accent,
  interactive,
  onAction,
  widthClass = "",
}: {
  card: PayloadCard;
  accent?: string;
  interactive: boolean;
  onAction?: (button: PayloadButton) => void;
  widthClass?: string;
}) {
  const image = safeMediaUrl(card.imageUrl);
  return (
    <div
      className={`fb-card overflow-hidden rounded-xl border border-zinc-200 bg-white ${widthClass}`}
    >
      {image ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          className="max-h-44 w-full object-cover"
        />
      ) : null}
      <div className="space-y-1.5 px-2.5 py-2">
        <p className="fb-card-title text-xs font-bold text-zinc-900">
          {card.title}
        </p>
        {card.text ? (
          <p className="fb-card-text whitespace-pre-wrap break-words text-[11px] leading-4 text-zinc-600">
            {card.text}
          </p>
        ) : null}
        <ButtonGroup
          buttons={card.buttons}
          accent={accent}
          interactive={interactive}
          onAction={onAction}
        />
      </div>
    </div>
  );
}

function ListRow({ item }: { item: PayloadListItem }) {
  const image = safeMediaUrl(item.imageUrl);
  return (
    <li className="flex items-start gap-2 border-t border-zinc-100 px-2.5 py-2 first:border-t-0">
      {image ? (
        <img
          src={image}
          alt=""
          loading="lazy"
          className="h-10 w-10 shrink-0 rounded-md object-cover"
        />
      ) : null}
      <div className="min-w-0 space-y-0.5">
        <p className="text-[11px] font-bold text-zinc-900">{item.title}</p>
        {item.text ? (
          <p className="whitespace-pre-wrap break-words text-[11px] leading-4 text-zinc-600">
            {item.text}
          </p>
        ) : null}
      </div>
    </li>
  );
}

/**
 * Shared renderer for every flow message in the widget, the contact page and
 * the test chat. Without `onAction`, buttons are read-only.
 */
export function FlowMessage({
  text,
  payload,
  accent,
  onAction,
  autoPlayAudio = false,
}: {
  text: string;
  payload?: MessagePayload | null;
  accent?: string;
  onAction?: (button: PayloadButton) => void;
  /** Only the newest TTS reply should autoplay (widget live arrival). */
  autoPlayAudio?: boolean;
}) {
  const parsed = payload ?? null;
  const interactive = Boolean(onAction);

  if (!parsed || parsed.kind === "text") {
    return (
      <p className="whitespace-pre-wrap break-words">{parsed?.text || text}</p>
    );
  }

  if (parsed.kind === "voice") {
    const audio = safeMediaUrl(parsed.url);
    return (
      <div className="space-y-1.5">
        <p className="whitespace-pre-wrap break-words">{parsed.text || text}</p>
        {audio ? (
          <AudioPlayer src={audio} autoPlay={autoPlayAudio} />
        ) : (
          <p className="text-[11px] text-zinc-500">The audio is unavailable.</p>
        )}
      </div>
    );
  }

  if (parsed.kind === "buttons" || parsed.kind === "quick_replies") {
    const buttons =
      parsed.kind === "buttons" ? parsed.buttons : parsed.replies;
    const heading = parsed.text || text;

    return (
      <div className="space-y-2">
        {heading ? (
          <p className="whitespace-pre-wrap break-words">{heading}</p>
        ) : null}
        <ButtonGroup
          buttons={buttons}
          accent={accent}
          interactive={interactive}
          onAction={onAction}
          quick={parsed.kind === "quick_replies"}
        />
      </div>
    );
  }

  if (parsed.kind === "image" || parsed.kind === "gif") {
    const image = safeMediaUrl(parsed.url);
    return (
      <div className="space-y-1.5">
        {image ? (
          <img
            src={image}
            alt={parsed.caption || ""}
            loading="lazy"
            className="max-h-64 w-full rounded-lg object-contain"
          />
        ) : (
          <p className="text-[11px] text-zinc-500">The image is unavailable.</p>
        )}
        <Caption text={parsed.caption} />
      </div>
    );
  }

  if (parsed.kind === "video") {
    const embed = videoEmbed(parsed.url);
    const direct = safeMediaUrl(parsed.url);

    return (
      <div className="space-y-1.5">
        {embed ? (
          <iframe
            src={embed.src}
            title="Video"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
            className="aspect-video w-full rounded-lg border border-zinc-200"
          />
        ) : direct ? (
          <video
            src={direct}
            controls
            playsInline
            className="max-h-64 w-full rounded-lg border border-zinc-200"
          />
        ) : (
          <p className="text-[11px] text-zinc-500">The video is unavailable.</p>
        )}
        <Caption text={parsed.caption} />
      </div>
    );
  }

  if (parsed.kind === "audio") {
    const audio = safeMediaUrl(parsed.url);
    return (
      <div className="space-y-1.5">
        {audio ? (
          <AudioPlayer src={audio} duration={parsed.duration} />
        ) : (
          <p className="text-[11px] text-zinc-500">The audio is unavailable.</p>
        )}
        <Caption text={parsed.caption} />
      </div>
    );
  }

  if (parsed.kind === "file") {
    const file = safeMediaUrl(parsed.url);
    const fileName = parsed.fileName || "Download file";
    return (
      <div className="space-y-1.5">
        {file ? (
          <a
            href={file}
            target="_blank"
            rel="noopener noreferrer"
            download={parsed.fileName || undefined}
            className="fb-file flex w-full items-center gap-2.5 rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-left text-zinc-700 transition hover:opacity-90"
          >
            <span
              aria-hidden="true"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-zinc-100 text-zinc-500"
            >
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M6 3.5h7l5 5v12H6v-17Z" />
                <path d="M13 3.5v5h5M9 13h6M9 16.5h4" />
              </svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[11px] font-semibold">
                {fileName}
              </span>
              {typeof parsed.fileSize === "number" && parsed.fileSize > 0 ? (
                <span className="block text-[10px] text-zinc-500">
                  {formatFileSize(parsed.fileSize)}
                </span>
              ) : null}
            </span>
            <span aria-hidden="true" className="shrink-0 text-zinc-400">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="M12 4v11M8 11l4 4 4-4M5 19h14" />
              </svg>
            </span>
          </a>
        ) : (
          <p className="text-[11px] text-zinc-500">The file is unavailable.</p>
        )}
        <Caption text={parsed.caption} />
      </div>
    );
  }

  if (parsed.kind === "link") {
    const image = safeMediaUrl(parsed.imageUrl);
    const href = safeMediaUrl(parsed.url);
    return (
      <div className="space-y-2">
        {parsed.text ? (
          <p className="whitespace-pre-wrap break-words">{parsed.text}</p>
        ) : null}
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="fb-card block overflow-hidden rounded-xl border border-zinc-200 bg-white transition hover:bg-zinc-50"
          >
            {image ? (
              <img
                src={image}
                alt=""
                loading="lazy"
                className="max-h-40 w-full object-cover"
              />
            ) : null}
            <div className="space-y-0.5 px-2.5 py-2">
              <p className="fb-card-title line-clamp-2 text-xs font-bold text-zinc-900">
                {parsed.title || parsed.url}
              </p>
              {parsed.description ? (
                <p className="fb-card-text line-clamp-2 text-[11px] leading-4 text-zinc-600">
                  {parsed.description}
                </p>
              ) : null}
              <p className="truncate text-[10px] text-zinc-400">
                {displayHost(parsed.url)}
              </p>
            </div>
          </a>
        ) : (
          <p className="text-[11px] text-zinc-500">The link is unavailable.</p>
        )}
      </div>
    );
  }

  if (parsed.kind === "card") {
    return (
      <CardBody
        card={parsed.card}
        accent={accent}
        interactive={interactive}
        onAction={onAction}
      />
    );
  }

  if (parsed.kind === "carousel") {
    return (
      <div className="fb-carousel -mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
        {parsed.cards.map((card, index) => (
          <CardBody
            key={`${card.title}-${index}`}
            card={card}
            accent={accent}
            interactive={interactive}
            onAction={onAction}
            widthClass="min-w-[210px] max-w-[230px] shrink-0 snap-start"
          />
        ))}
      </div>
    );
  }

  if (parsed.kind === "list") {
    return (
      <div className="space-y-2">
        {parsed.header ? (
          <p className="text-xs font-bold text-zinc-900">{parsed.header}</p>
        ) : null}
        {parsed.text ? (
          <p className="whitespace-pre-wrap break-words text-[11px] leading-4 text-zinc-600">
            {parsed.text}
          </p>
        ) : null}
        <ul className="fb-list overflow-hidden rounded-xl border border-zinc-200 bg-white">
          {parsed.items.map((item, index) => (
            <ListRow key={`${item.title}-${index}`} item={item} />
          ))}
        </ul>
      </div>
    );
  }

  // embed
  const embedUrl = parsed.url ? safeEmbedUrl(parsed.url) : null;
  const height = Math.min(Math.max(parsed.height, 120), 800);

  if (!embedUrl && !parsed.html.trim()) {
    return <p className="text-[11px] text-zinc-500">Embedded content is unavailable.</p>;
  }

  return (
    <iframe
      src={embedUrl ?? undefined}
      srcDoc={embedUrl ? undefined : parsed.html}
      title="Embedded content"
      sandbox="allow-scripts allow-popups allow-forms"
      referrerPolicy="no-referrer"
      style={{ height }}
      className="w-full rounded-lg border border-zinc-200 bg-white"
    />
  );
}

export function parseStoredPayload(value: unknown): MessagePayload | null {
  return parseMessagePayload(value);
}
