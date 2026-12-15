/**
 * Pure helpers for the content nodes (media, links, embeds).
 *
 * Nothing here touches Node or the database: the builder, validation and the
 * widget renderer all import these.
 */

import type { FlowStepType } from "@/lib/flows/types";

export const MEDIA_NODE_TYPES = [
  "image",
  "gif",
  "video",
  "audio",
  "file",
] as const;

export type MediaNodeType = (typeof MEDIA_NODE_TYPES)[number];

export function isMediaNodeType(type: FlowStepType): type is MediaNodeType {
  return (MEDIA_NODE_TYPES as readonly string[]).includes(type);
}

export const MEDIA_NODE_LABELS: Record<MediaNodeType, string> = {
  image: "Image",
  gif: "GIF",
  video: "Video",
  audio: "Audio",
  file: "File",
};

export const MEDIA_UPLOAD_ACCEPT: Record<MediaNodeType, string> = {
  image: "image/png,image/jpeg,image/webp,image/avif",
  gif: "image/gif",
  video: "video/mp4,video/webm,video/quicktime",
  audio: "audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm",
  file: ".pdf,.zip,.txt,.csv,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.rtf",
};

/** Host + path shown on a link card. */
export function displayHost(value: string): string {
  try {
    return new URL(value).host.replace(/^www\./, "");
  } catch {
    return value;
  }
}

/** True for http(s) URLs; `{variable}` tokens count as placeholders. */
export function isHttpUrl(value: string): boolean {
  const candidate = value.replace(/\{[A-Za-z_][A-Za-z0-9_]*\}/g, "x").trim();
  try {
    const url = new URL(candidate);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

const UPLOAD_PATH_PATTERN =
  /^\/uploads\/[A-Za-z0-9_-]{1,64}\/[A-Za-z0-9._-]{1,160}$/;

export function isUploadPath(value: string): boolean {
  return UPLOAD_PATH_PATTERN.test(value.trim());
}

/**
 * Media URLs may be a normal http(s) URL or one of our own upload paths.
 * Anything else (javascript:, data:, protocol-relative) is rejected.
 */
export function isAcceptableMediaUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith("/")) return isUploadPath(trimmed);
  return isHttpUrl(trimmed);
}

/** Safe URL for an `<img>`, `<video>` or `<a>`; null when unsupported. */
export function safeMediaUrl(value: string | null | undefined): string | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("/")) return isUploadPath(trimmed) ? trimmed : null;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export type VideoEmbed = {
  provider: "youtube" | "vimeo";
  src: string;
};

const YOUTUBE_ID = /^[A-Za-z0-9_-]{6,64}$/;
const VIMEO_ID = /^\d{1,15}$/;

/** Turns a YouTube/Vimeo page URL into a privacy-friendly embed URL. */
export function videoEmbed(value: string): VideoEmbed | null {
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, "");

  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] ?? "";
    return YOUTUBE_ID.test(id)
      ? { provider: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` }
      : null;
  }

  if (host === "youtube.com" || host === "m.youtube.com") {
    const fromQuery = url.searchParams.get("v") ?? "";
    const fromPath =
      /^\/(?:embed|shorts|live)\/([^/?#]+)/.exec(url.pathname)?.[1] ?? "";
    const id = fromQuery || fromPath;
    return YOUTUBE_ID.test(id)
      ? { provider: "youtube", src: `https://www.youtube-nocookie.com/embed/${id}` }
      : null;
  }

  if (host === "vimeo.com" || host === "player.vimeo.com") {
    const id =
      /(?:^|\/)(\d{1,15})(?:$|[/?#])/.exec(url.pathname)?.[1] ?? "";
    return VIMEO_ID.test(id)
      ? { provider: "vimeo", src: `https://player.vimeo.com/video/${id}` }
      : null;
  }

  return null;
}

/** Iframe URL that can be embedded; only http(s) is accepted. */
export function safeEmbedUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}
