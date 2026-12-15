import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

import { maxUploadBytes } from "@/lib/flows/config";
import {
  MEDIA_NODE_TYPES,
  type MediaNodeType,
} from "@/lib/flows/media";

export class UploadError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "UploadError";
    this.status = status;
  }
}

type Rule = {
  extensions: string[];
  mimes: string[];
};

const RULES: Record<MediaNodeType, Rule> = {
  image: {
    extensions: ["png", "jpg", "jpeg", "webp", "avif"],
    mimes: ["image/png", "image/jpeg", "image/webp", "image/avif"],
  },
  gif: {
    extensions: ["gif"],
    mimes: ["image/gif"],
  },
  video: {
    extensions: ["mp4", "webm", "mov"],
    mimes: ["video/mp4", "video/webm", "video/quicktime"],
  },
  audio: {
    extensions: ["mp3", "wav", "ogg", "m4a", "webm"],
    mimes: [
      "audio/mpeg",
      "audio/wav",
      "audio/x-wav",
      "audio/ogg",
      "audio/mp4",
      "audio/webm",
    ],
  },
  file: {
    extensions: [
      "pdf",
      "zip",
      "txt",
      "csv",
      "doc",
      "docx",
      "xls",
      "xlsx",
      "ppt",
      "pptx",
      "odt",
      "ods",
      "rtf",
    ],
    mimes: [
      "application/pdf",
      "application/zip",
      "text/plain",
      "text/csv",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "application/vnd.ms-excel",
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "application/vnd.ms-powerpoint",
      "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      "application/vnd.oasis.opendocument.text",
      "application/vnd.oasis.opendocument.spreadsheet",
      "application/rtf",
    ],
  },
};

const MIME_EXTENSION: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "application/pdf": "pdf",
  "application/zip": "zip",
  "text/plain": "txt",
  "text/csv": "csv",
};

export function parseUploadKind(value: unknown): MediaNodeType {
  const kind = typeof value === "string" ? value.trim() : "";
  if (!(MEDIA_NODE_TYPES as readonly string[]).includes(kind)) {
    throw new UploadError("Choose what kind of file this is.");
  }
  return kind as MediaNodeType;
}

function extensionOf(name: string): string {
  const match = /\.([A-Za-z0-9]{1,8})$/.exec(name.trim());
  return match ? match[1].toLowerCase() : "";
}

function hasMagic(
  bytes: Uint8Array,
  kind: MediaNodeType,
  extension: string,
): boolean {
  if (kind === "image" || kind === "gif") {
    if (extension === "png") {
      return (
        bytes[0] === 0x89 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x4e &&
        bytes[3] === 0x47
      );
    }
    if (extension === "jpg" || extension === "jpeg") {
      return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    }
    if (extension === "gif") {
      return (
        bytes[0] === 0x47 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x38
      );
    }
    if (extension === "webp") {
      return (
        bytes[0] === 0x52 &&
        bytes[1] === 0x49 &&
        bytes[2] === 0x46 &&
        bytes[3] === 0x46 &&
        bytes[8] === 0x57 &&
        bytes[9] === 0x45 &&
        bytes[10] === 0x42 &&
        bytes[11] === 0x50
      );
    }
    if (extension === "avif") {
      return (
        bytes[4] === 0x66 &&
        bytes[5] === 0x74 &&
        bytes[6] === 0x79 &&
        bytes[7] === 0x70
      );
    }
    return false;
  }
  return true;
}

export type SavedUpload = {
  url: string;
  name: string;
  size: number;
  mime: string;
};

/** Removes every upload of a deleted bot. */
export async function deleteBotUploads(botId: string): Promise<void> {
  await rm(path.join(process.cwd(), "public", "uploads", botId), {
    recursive: true,
    force: true,
  });
}

/**
 * Stores one uploaded file under `public/uploads/<botId>/`.
 *
 * Names are generated, never taken from the visitor/agency filename, and the
 * extension is checked against the node kind. HTML/SVG/JS uploads are rejected
 * by the allowlist, so a file can never be served as an active document.
 */
export async function saveUpload(
  botId: string,
  kind: MediaNodeType,
  file: File,
): Promise<SavedUpload> {
  const rule = RULES[kind];
  if (!rule) throw new UploadError("Choose what kind of file this is.");

  if (!file || typeof file.arrayBuffer !== "function") {
    throw new UploadError("Choose a file to upload.");
  }
  if (file.size <= 0) throw new UploadError("That file is empty.");

  const limit = maxUploadBytes();
  if (file.size > limit) {
    throw new UploadError(
      `That file is too large (${Math.round(limit / (1024 * 1024))} MB max).`,
      413,
    );
  }

  const originalName = (file.name || "file").trim().slice(0, 255);
  const declaredMime = (file.type || "").toLowerCase().trim();
  const extension =
    extensionOf(originalName) ||
    MIME_EXTENSION[declaredMime] ||
    "";

  if (!extension || !rule.extensions.includes(extension)) {
    throw new UploadError(
      `That file type is not allowed here. Use: ${rule.extensions
        .map((entry) => `.${entry}`)
        .join(", ")}.`,
    );
  }
  if (declaredMime && !rule.mimes.includes(declaredMime)) {
    throw new UploadError("That file type does not match this node.");
  }

  const buffer = new Uint8Array(await file.arrayBuffer());
  if (!hasMagic(buffer.subarray(0, 16), kind, extension)) {
    throw new UploadError("That file does not look like a valid file.");
  }

  const fileName = `${randomUUID()}.${extension}`;
  const directory = path.join(process.cwd(), "public", "uploads", botId);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, fileName), buffer, { flag: "wx" });

  return {
    url: `/uploads/${botId}/${fileName}`,
    name: originalName,
    size: file.size,
    mime: declaredMime || `application/octet-stream`,
  };
}
