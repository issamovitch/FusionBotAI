import "server-only";

import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, unlink, writeFile } from "node:fs/promises";
import path from "node:path";

import type { KnowledgeFileKind } from "@/lib/knowledge/config";

const STORED_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,159}$/;
const BOT_ID = /^[A-Za-z0-9_-]{1,64}$/;

function rootDirectory(): string {
  return path.join(process.cwd(), "storage", "knowledge");
}

function botDirectory(botId: string): string {
  if (!BOT_ID.test(botId) || path.basename(botId) !== botId) {
    throw new Error("Invalid chatbot id for Knowledge Base storage.");
  }
  return path.join(rootDirectory(), botId);
}

function storedPath(botId: string, storageName: string): string {
  if (!STORED_NAME.test(storageName) || path.basename(storageName) !== storageName) {
    throw new Error("Invalid Knowledge Base file name.");
  }
  return path.join(botDirectory(botId), storageName);
}

/** Saves raw uploaded bytes under private server storage and returns the stored name. */
export async function saveKnowledgeUpload(
  botId: string,
  kind: KnowledgeFileKind,
  bytes: Uint8Array,
): Promise<string> {
  const storageName = `${randomUUID()}.${kind}`;
  const directory = botDirectory(botId);
  await mkdir(directory, { recursive: true });
  await writeFile(storedPath(botId, storageName), bytes, { flag: "wx" });
  return storageName;
}

export async function readKnowledgeUpload(
  botId: string,
  storageName: string,
): Promise<Uint8Array> {
  return readFile(storedPath(botId, storageName));
}

/** Deletes one stored upload. Missing files are ignored. */
export async function deleteKnowledgeUpload(
  botId: string,
  storageName: string,
): Promise<void> {
  try {
    await unlink(storedPath(botId, storageName));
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
}

/** Removes all Knowledge Base uploads for a bot (best-effort cleanup). */
export async function deleteBotKnowledgeUploads(botId: string): Promise<void> {
  try {
    await rm(botDirectory(botId), { recursive: true, force: true });
  } catch {
    /* cleanup is best effort */
  }
}

/** Quick server-side file signature validation before storing. */
export function validateKnowledgeFileBytes(
  kind: KnowledgeFileKind,
  bytes: Uint8Array,
): string | null {
  if (bytes.length === 0) return "That file is empty. Choose a file with content.";
  if (kind === "pdf") {
    const header = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
    if (!header.includes("%PDF-")) return "That file is not a valid PDF.";
  } else if (kind === "docx") {
    const isZip =
      bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b;
    const isOle =
      bytes.length >= 8 &&
      bytes[0] === 0xd0 &&
      bytes[1] === 0xcf &&
      bytes[2] === 0x11 &&
      bytes[3] === 0xe0 &&
      bytes[4] === 0xa1 &&
      bytes[5] === 0xb1 &&
      bytes[6] === 0x1a &&
      bytes[7] === 0xe1;
    if (!isZip && !isOle) {
      return "That file is not a valid DOCX file.";
    }
  } else {
    if (bytes.length > 0) {
      const sample = Buffer.from(bytes.subarray(0, 4096));
      const nullCount = sample.filter((byte) => byte === 0).length;
      if (nullCount > sample.length / 8) {
        return "That file does not look like a plain text file.";
      }
    }
  }
  return null;
}
