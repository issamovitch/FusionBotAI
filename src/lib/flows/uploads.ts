import "server-only";

import { randomUUID } from "node:crypto";
import {
  copyFile,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  unlink,
  writeFile,
} from "node:fs/promises";
import path from "node:path";

import { db } from "@/lib/db";
import { maxUploadBytes } from "@/lib/flows/config";
import {
  kindFromFileName,
  mimeFromFileName,
  type BotFile,
} from "@/lib/flows/files";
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

/** Original upload metadata kept beside generated storage names. */
export type UploadMeta = {
  name: string;
  size?: number;
  mime?: string;
};

export type UploadInfo = {
  storedName: string;
  name: string;
  size: number;
  mime: string;
};

const STORED_FILE_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;
const META_DIRECTORY = ".meta";

function botUploadDirectory(botId: string): string {
  return path.join(process.cwd(), "public", "uploads", botId);
}

function metaPath(botId: string, storedName: string): string {
  return path.join(
    botUploadDirectory(botId),
    META_DIRECTORY,
    `${storedName}.json`,
  );
}

async function writeUploadMeta(
  botId: string,
  storedName: string,
  meta: UploadMeta,
): Promise<void> {
  try {
    const directory = path.join(botUploadDirectory(botId), META_DIRECTORY);
    await mkdir(directory, { recursive: true });
    await writeFile(metaPath(botId, storedName), JSON.stringify(meta), {
      flag: "w",
    });
  } catch (error) {
    // The file itself is already saved; metadata is best-effort.
    console.warn(
      "[flows/uploads] Could not save upload metadata:",
      error instanceof Error ? error.message : "unknown error",
    );
  }
}

async function readUploadMeta(
  botId: string,
  storedName: string,
): Promise<UploadMeta | null> {
  if (
    !STORED_FILE_NAME.test(storedName) ||
    path.basename(storedName) !== storedName
  ) {
    return null;
  }
  try {
    const raw = await readFile(metaPath(botId, storedName), "utf8");
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null;
    }
    const record = parsed as Record<string, unknown>;
    const name =
      typeof record.name === "string" ? record.name.trim().slice(0, 255) : "";
    if (!name) return null;
    const meta: UploadMeta = { name };
    if (
      typeof record.size === "number" &&
      Number.isFinite(record.size) &&
      record.size >= 0
    ) {
      meta.size = record.size;
    }
    if (typeof record.mime === "string" && record.mime.trim()) {
      meta.mime = record.mime.trim();
    }
    return meta;
  } catch {
    return null;
  }
}

function storedNameFromUrl(botId: string, url: string): string | null {
  const prefix = `/uploads/${botId}/`;
  if (!url.startsWith(prefix)) return null;
  const name = url.slice(prefix.length).split(/[?#]/)[0] ?? "";
  if (
    !name ||
    !STORED_FILE_NAME.test(name) ||
    path.basename(name) !== name
  ) {
    return null;
  }
  return name;
}

/** Resolves the original name/size of a stored upload from its public URL. */
export async function uploadInfoForUrl(
  botId: string,
  url: string,
): Promise<UploadInfo | null> {
  const storedName = storedNameFromUrl(botId, url);
  if (!storedName) return null;
  const meta = await readUploadMeta(botId, storedName);
  const info = await stat(
    path.join(botUploadDirectory(botId), storedName),
  ).catch(() => null);
  if (!meta && !info) return null;
  return {
    storedName,
    name: meta?.name || storedName,
    size: meta?.size ?? info?.size ?? 0,
    mime: meta?.mime || mimeFromFileName(storedName),
  };
}

/** Removes every upload of a deleted bot. */
export async function deleteBotUploads(botId: string): Promise<void> {
  await rm(path.join(process.cwd(), "public", "uploads", botId), {
    recursive: true,
    force: true,
  });
}

/** Copies every stored upload (and its metadata) to another bot's folder. */
export async function copyBotUploads(
  sourceBotId: string,
  targetBotId: string,
): Promise<number> {
  if (!sourceBotId || !targetBotId || sourceBotId === targetBotId) return 0;
  const sourceDir = botUploadDirectory(sourceBotId);
  const targetDir = botUploadDirectory(targetBotId);
  if (path.resolve(sourceDir) === path.resolve(targetDir)) return 0;

  let copied = 0;

  async function copyDirectory(source: string, target: string): Promise<void> {
    let entries;
    try {
      entries = await readdir(source, { withFileTypes: true });
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "code" in error &&
        (error as { code?: string }).code === "ENOENT"
      ) {
        return;
      }
      throw error;
    }
    await mkdir(target, { recursive: true });
    for (const entry of entries) {
      const from = path.join(source, entry.name);
      const to = path.join(target, entry.name);
      if (entry.isDirectory()) {
        await copyDirectory(from, to);
      } else if (entry.isFile()) {
        await copyFile(from, to);
        if (!entry.name.startsWith(".")) copied += 1;
      }
    }
  }

  await copyDirectory(sourceDir, targetDir);
  return copied;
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
  const directory = botUploadDirectory(botId);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, fileName), buffer, { flag: "wx" });
  await writeUploadMeta(botId, fileName, {
    name: originalName,
    size: file.size,
    mime: declaredMime || "application/octet-stream",
  });

  return {
    url: `/uploads/${botId}/${fileName}`,
    name: originalName,
    size: file.size,
    mime: declaredMime || `application/octet-stream`,
  };
}

/** Stores generated audio (e.g. an ElevenLabs TTS reply) under the bot's uploads. */
export async function saveGeneratedAudio(
  botId: string,
  bytes: Uint8Array,
  mime = "audio/mpeg",
): Promise<SavedUpload> {
  if (!bytes.byteLength) {
    throw new UploadError("The generated audio was empty.");
  }
  const limit = maxUploadBytes();
  if (bytes.byteLength > limit) {
    throw new UploadError("The generated audio is too large.", 413);
  }
  const normalizedMime = mime.split(";")[0].trim().toLowerCase();
  const extension =
    normalizedMime === "audio/mp3" || normalizedMime === "audio/mpeg"
      ? "mp3"
      : MIME_EXTENSION[normalizedMime] || "mp3";
  if (!["mp3", "wav", "ogg", "m4a", "webm"].includes(extension)) {
    throw new UploadError("Unsupported generated audio type.");
  }
  const fileName = `${randomUUID()}.${extension}`;
  const directory = botUploadDirectory(botId);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, fileName), bytes, { flag: "wx" });
  const displayName = `voice-reply.${extension}`;
  await writeUploadMeta(botId, fileName, {
    name: displayName,
    size: bytes.byteLength,
    mime: normalizedMime || "audio/mpeg",
  });
  return {
    url: `/uploads/${botId}/${fileName}`,
    name: displayName,
    size: bytes.byteLength,
    mime: normalizedMime || "audio/mpeg",
  };
}

type FileReference = {
  displayName: string;
  flows: Set<string>;
};

function markFileReference(
  refs: Map<string, FileReference>,
  storedName: string,
  displayName: string,
  flowName: string,
): void {
  if (!storedName || storedName.includes("/") || storedName.includes("\\")) {
    return;
  }
  const existing = refs.get(storedName) ?? {
    displayName: "",
    flows: new Set<string>(),
  };
  if (displayName && !existing.displayName) {
    existing.displayName = displayName;
  }
  existing.flows.add(flowName);
  refs.set(storedName, existing);
}

function collectUploadRefs(
  value: unknown,
  prefix: string,
  flowName: string,
  refs: Map<string, FileReference>,
): void {
  if (Array.isArray(value)) {
    for (const entry of value) {
      collectUploadRefs(entry, prefix, flowName, refs);
    }
    return;
  }
  if (!value || typeof value !== "object") return;

  const record = value as Record<string, unknown>;
  const url = typeof record.url === "string" ? record.url : "";
  if (url.startsWith(prefix)) {
    markFileReference(
      refs,
      url.slice(prefix.length),
      typeof record.fileName === "string" ? record.fileName.trim() : "",
      flowName,
    );
  }

  for (const [key, entry] of Object.entries(record)) {
    if (key === "url") continue;
    if (typeof entry === "string") {
      if (entry.startsWith(prefix)) {
        markFileReference(
          refs,
          entry.slice(prefix.length),
          typeof record.fileName === "string" ? record.fileName.trim() : "",
          flowName,
        );
      }
      continue;
    }
    collectUploadRefs(entry, prefix, flowName, refs);
  }
}

/** Lists every stored upload for one chatbot, including flow usage metadata. */
export async function listBotUploads(botId: string): Promise<BotFile[]> {
  const directory = path.join(process.cwd(), "public", "uploads", botId);

  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return [];
    }
    throw error;
  }

  const prefix = `/uploads/${botId}/`;
  const refs = new Map<string, FileReference>();
  const flows = await db.flow
    .findMany({
      where: { botId },
      select: {
        name: true,
        steps: { select: { config: true } },
      },
    })
    .catch(() => []);
  for (const flow of flows) {
    for (const step of flow.steps) {
      collectUploadRefs(step.config, prefix, flow.name, refs);
    }
  }

  const files = await Promise.all(
    entries
      .filter((entry) => entry.isFile() && !entry.name.startsWith("."))
      .map(async (entry): Promise<BotFile | null> => {
        const info = await stat(path.join(directory, entry.name)).catch(
          () => null,
        );
        if (!info?.isFile()) return null;
        const reference = refs.get(entry.name);
        const meta = await readUploadMeta(botId, entry.name);
        return {
          name: entry.name,
          url: `/uploads/${botId}/${entry.name}`,
          displayName:
            meta?.name || reference?.displayName || entry.name,
          size: info.size,
          mime:
            meta?.mime && meta.mime !== "application/octet-stream"
              ? meta.mime
              : mimeFromFileName(entry.name),
          kind: kindFromFileName(entry.name),
          createdAt: info.mtime.toISOString(),
          usedBy: reference ? [...reference.flows] : [],
        };
      }),
  );

  return files
    .filter((file): file is BotFile => Boolean(file))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** Deletes one stored upload from `public/uploads/<botId>/`. */
export async function deleteBotUpload(
  botId: string,
  fileName: string,
): Promise<boolean> {
  const name = fileName.trim();
  if (!STORED_FILE_NAME.test(name) || path.basename(name) !== name) {
    throw new UploadError("Invalid file name.", 400);
  }
  await unlink(metaPath(botId, name)).catch(() => undefined);
  try {
    await unlink(path.join(botUploadDirectory(botId), name));
    return true;
  } catch (error) {
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      (error as { code?: string }).code === "ENOENT"
    ) {
      return false;
    }
    throw error;
  }
}
