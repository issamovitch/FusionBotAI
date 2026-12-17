import "server-only";

import mammoth from "mammoth";
import { extractText } from "unpdf";

import type { KnowledgeFileKind } from "@/lib/knowledge/config";

export class KnowledgeExtractionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "KnowledgeExtractionError";
  }
}

function normalizeExtractedText(raw: string): string {
  return raw
    .replace(/\u0000/g, "")
    .replace(/[\u0001-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function decodeTextBytes(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder("utf-16le").decode(bytes.slice(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    const buffer = Buffer.from(bytes);
    let output = "";
    for (let index = 2; index + 1 < buffer.length; index += 2) {
      output += String.fromCharCode((buffer[index] << 8) | buffer[index + 1]);
    }
    return output;
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder("utf-8").decode(bytes.slice(3));
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("windows-1252").decode(bytes);
    } catch {
      return Buffer.from(bytes).toString("latin1");
    }
  }
}

function extractTxt(bytes: Uint8Array): string {
  return normalizeExtractedText(decodeTextBytes(bytes));
}

function errorText(error: unknown): string {
  if (error && typeof error === "object") {
    const name =
      "name" in error ? String((error as { name?: unknown }).name ?? "") : "";
    const message =
      "message" in error
        ? String((error as { message?: unknown }).message ?? "")
        : "";
    return `${name} ${message}`.toLowerCase();
  }
  return error instanceof Error
    ? error.message.toLowerCase()
    : String(error).toLowerCase();
}

function looksPasswordProtected(error: unknown): boolean {
  return /password|encrypted/i.test(errorText(error));
}

async function extractPdf(bytes: Uint8Array): Promise<string> {
  try {
    const result = await extractText(new Uint8Array(bytes), {
      mergePages: true,
    });
    const text = Array.isArray(result.text)
      ? result.text.join("\n\n")
      : (result.text ?? "");
    return normalizeExtractedText(text);
  } catch (error) {
    if (looksPasswordProtected(error)) {
      throw new KnowledgeExtractionError(
        "This PDF is password-protected and cannot be read. Remove the password and try again.",
      );
    }
    throw new KnowledgeExtractionError("This PDF file could not be read.");
  }
}

async function extractDocx(bytes: Uint8Array): Promise<string> {
  // Password-protected Office documents are OLE compound files, not ZIP/DOCX.
  if (
    bytes.length >= 8 &&
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0 &&
    bytes[4] === 0xa1 &&
    bytes[5] === 0xb1 &&
    bytes[6] === 0x1a &&
    bytes[7] === 0xe1
  ) {
    throw new KnowledgeExtractionError(
      "This DOCX is password-protected and cannot be read. Remove the password and try again.",
    );
  }

  try {
    const result = await mammoth.extractRawText({
      buffer: Buffer.from(bytes),
    });
    const value = result.value ?? "";
    if (
      !value.trim() &&
      Array.isArray(result.messages) &&
      result.messages.some((entry) => entry.type === "error")
    ) {
      throw new KnowledgeExtractionError("This DOCX file could not be read.");
    }
    return normalizeExtractedText(value);
  } catch (error) {
    if (error instanceof KnowledgeExtractionError) throw error;
    if (looksPasswordProtected(error)) {
      throw new KnowledgeExtractionError(
        "This DOCX is password-protected and cannot be read. Remove the password and try again.",
      );
    }
    throw new KnowledgeExtractionError("This DOCX file could not be read.");
  }
}

export async function extractKnowledgeText(
  kind: KnowledgeFileKind,
  bytes: Uint8Array,
): Promise<string> {
  if (bytes.length === 0) return "";
  if (kind === "txt") return extractTxt(bytes);
  if (kind === "docx") return extractDocx(bytes);
  return extractPdf(bytes);
}
