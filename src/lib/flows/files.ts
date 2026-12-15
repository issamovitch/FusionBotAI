/**
 * Shared metadata helpers for uploaded chatbot files.
 *
 * Kept free of server-only imports so the Files page and file manager can
 * render previews and filters in the browser.
 */

import type { MediaNodeType } from "@/lib/flows/media";

export type BotFile = {
  /** Stored filename on disk (uuid.ext). */
  name: string;
  /** Public URL under /uploads/<botId>/. */
  url: string;
  /** Original filename when a flow node saved it, otherwise the stored name. */
  displayName: string;
  size: number;
  mime: string;
  kind: MediaNodeType;
  createdAt: string;
  /** Names of flows that currently reference this file. */
  usedBy: string[];
};

export const FILE_KINDS: MediaNodeType[] = [
  "image",
  "gif",
  "video",
  "audio",
  "file",
];

export const FILE_KIND_LABELS: Record<MediaNodeType, string> = {
  image: "Image",
  gif: "GIF",
  video: "Video",
  audio: "Audio",
  file: "File",
};

const IMAGE_EXTENSIONS = ["png", "jpg", "jpeg", "webp", "avif"];
const VIDEO_EXTENSIONS = ["mp4", "webm", "mov"];
const AUDIO_EXTENSIONS = ["mp3", "wav", "ogg", "m4a"];

export function fileExtension(name: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

export function kindFromFileName(name: string): MediaNodeType {
  const extension = fileExtension(name);
  if (extension === "gif") return "gif";
  if (IMAGE_EXTENSIONS.includes(extension)) return "image";
  if (VIDEO_EXTENSIONS.includes(extension)) return "video";
  if (AUDIO_EXTENSIONS.includes(extension)) return "audio";
  return "file";
}

export function mimeFromFileName(name: string): string {
  const extension = fileExtension(name);
  if (extension === "png") return "image/png";
  if (extension === "jpg" || extension === "jpeg") return "image/jpeg";
  if (extension === "webp") return "image/webp";
  if (extension === "avif") return "image/avif";
  if (extension === "gif") return "image/gif";
  if (extension === "mp4") return "video/mp4";
  if (extension === "webm") return "video/webm";
  if (extension === "mov") return "video/quicktime";
  if (extension === "mp3") return "audio/mpeg";
  if (extension === "wav") return "audio/wav";
  if (extension === "ogg") return "audio/ogg";
  if (extension === "m4a") return "audio/mp4";
  if (extension === "pdf") return "application/pdf";
  if (extension === "zip") return "application/zip";
  if (extension === "txt") return "text/plain";
  if (extension === "csv") return "text/csv";
  return "application/octet-stream";
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  const decimals = index === 0 || value >= 10 ? 0 : 1;
  return `${value.toFixed(decimals)} ${units[index]}`;
}

export function formatFileDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}
