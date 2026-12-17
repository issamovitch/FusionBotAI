import "server-only";

import { fetchPublic, UnsafeUrlError } from "@/lib/crawl/ssrf";

export const MAGIC_PREVIEW_TIMEOUT_MS = 10_000;
export const MAGIC_PREVIEW_MAX_REDIRECTS = 3;
export const MAGIC_PREVIEW_MAX_BYTES = 5 * 1024 * 1024;
export const MAGIC_PREVIEW_CACHE_TTL_MS = 10 * 60 * 1000;
const MAX_CACHE_ENTRIES = 30;

export type ProxiedPreviewResult =
  | { ok: true; html: string }
  | { ok: false; reason: string };

type CacheEntry = {
  html: string;
  expiresAt: number;
};

const previewCache = new Map<string, CacheEntry>();

function pruneCache(now = Date.now()): void {
  for (const [key, entry] of previewCache) {
    if (entry.expiresAt <= now) previewCache.delete(key);
  }
}

function cacheKey(targetUrl: string): string {
  try {
    const url = new URL(targetUrl);
    url.hash = "";
    return url.toString();
  } catch {
    return targetUrl;
  }
}

function getCached(key: string): string | null {
  const entry = previewCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    previewCache.delete(key);
    return null;
  }
  return entry.html;
}

function setCached(key: string, html: string): void {
  const now = Date.now();
  pruneCache(now);
  while (previewCache.size >= MAX_CACHE_ENTRIES) {
    const oldest = previewCache.keys().next().value;
    if (typeof oldest !== "string") break;
    previewCache.delete(oldest);
  }
  previewCache.set(key, {
    html,
    expiresAt: now + MAGIC_PREVIEW_CACHE_TTL_MS,
  });
}

class PreviewFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PreviewFetchError";
  }
}

function isTimeoutError(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const name = "name" in error ? String((error as { name?: unknown }).name) : "";
  if (name === "TimeoutError" || name === "AbortError") return true;
  const message =
    error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return message.includes("timeout") || message.includes("timed out") || message.includes("aborted");
}

function failureReason(error: unknown): string {
  if (error instanceof PreviewFetchError) return error.message;
  if (error instanceof UnsafeUrlError) {
    return "This website's address is not available for preview.";
  }
  if (isTimeoutError(error)) {
    return "The website took too long to respond.";
  }
  const message = error instanceof Error ? error.message.toLowerCase() : "";
  if (message.includes("redirect")) {
    return "The website redirected too many times.";
  }
  return "The website is unavailable right now.";
}

function parseCharset(contentType: string): string | null {
  const match = /charset\s*=\s*"?([^";\s]+)"?/i.exec(contentType);
  return match?.[1]?.trim() || null;
}

function decodeHtml(bytes: Uint8Array, contentType: string): string {
  const charset = parseCharset(contentType);
  if (charset) {
    try {
      return new TextDecoder(charset.toLowerCase()).decode(bytes);
    } catch {
      /* fall back to UTF-8 */
    }
  }
  return new TextDecoder("utf-8").decode(bytes);
}

function isHtmlContentType(contentType: string): boolean {
  const type = contentType.split(";")[0]?.trim().toLowerCase() ?? "";
  return type === "text/html" || type === "application/xhtml+xml";
}

function looksLikeHtml(html: string): boolean {
  const start = html.slice(0, 1024).trimStart().toLowerCase();
  return start.startsWith("<!doctype html") || start.startsWith("<html") || start.includes("<head");
}

async function readBodyWithLimit(response: Response): Promise<Uint8Array> {
  const contentLength = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > MAGIC_PREVIEW_MAX_BYTES) {
    await response.body?.cancel().catch(() => undefined);
    throw new PreviewFetchError("The page is too large to preview (5 MB max).");
  }

  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAGIC_PREVIEW_MAX_BYTES) {
        await reader.cancel().catch(() => undefined);
        throw new PreviewFetchError("The page is too large to preview (5 MB max).");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }

  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

const META_TAG_PATTERN = /<meta\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;

function stripBlockingMetaTags(html: string): string {
  return html.replace(META_TAG_PATTERN, (tag) => {
    const match =
      /\bhttp-equiv\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i.exec(tag);
    if (!match) return tag;
    const value = (match[1] ?? match[2] ?? match[3] ?? "").trim().toLowerCase();
    if (value === "content-security-policy" || value === "x-frame-options") {
      return "";
    }
    return tag;
  });
}

function escapeHtmlAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function insertBaseTag(html: string, baseHref: string): string {
  const baseTag = `<base href="${escapeHtmlAttribute(baseHref)}">`;

  const head = /<head\b[^>]*>/i.exec(html);
  if (head && head.index !== undefined) {
    const insertAt = head.index + head[0].length;
    return `${html.slice(0, insertAt)}${baseTag}${html.slice(insertAt)}`;
  }

  const htmlTag = /<html\b[^>]*>/i.exec(html);
  if (htmlTag && htmlTag.index !== undefined) {
    const insertAt = htmlTag.index + htmlTag[0].length;
    return `${html.slice(0, insertAt)}<head>${baseTag}</head>${html.slice(insertAt)}`;
  }

  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  if (doctype && doctype.index !== undefined) {
    const insertAt = doctype.index + doctype[0].length;
    return `${html.slice(0, insertAt)}<head>${baseTag}</head>${html.slice(insertAt)}`;
  }

  return `<head>${baseTag}</head>${html}`;
}

function rewriteProxiedHtml(html: string, originalUrl: string): string {
  return insertBaseTag(stripBlockingMetaTags(html), originalUrl);
}

/**
 * Fetches a page that blocks iframes so the Magic Link demo can render its
 * HTML directly on the separate DEMO_URL origin. Uses the same SSRF guard as
 * link previews. Successful HTML is cached for 10 minutes per URL.
 */
export async function fetchProxiedPreview(
  targetUrl: string,
): Promise<ProxiedPreviewResult> {
  const key = cacheKey(targetUrl);
  const cached = getCached(key);
  if (cached !== null) return { ok: true, html: cached };

  let response: Response;
  try {
    response = await fetchPublic(
      targetUrl,
      {
        method: "GET",
        headers: { Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8" },
      },
      {
        timeoutMs: MAGIC_PREVIEW_TIMEOUT_MS,
        maxRedirects: MAGIC_PREVIEW_MAX_REDIRECTS,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
      },
    );
  } catch (error) {
    return { ok: false, reason: failureReason(error) };
  }

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);
    return {
      ok: false,
      reason: `The website returned an error (HTTP ${response.status}).`,
    };
  }

  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.trim() && !isHtmlContentType(contentType)) {
    await response.body?.cancel().catch(() => undefined);
    return { ok: false, reason: "The website did not return an HTML page." };
  }

  let bytes: Uint8Array;
  try {
    bytes = await readBodyWithLimit(response);
  } catch (error) {
    return { ok: false, reason: failureReason(error) };
  }

  const decoded = decodeHtml(bytes, contentType);
  if (contentType.trim() || looksLikeHtml(decoded)) {
    if (!decoded.trim()) {
      return { ok: false, reason: "The website returned an empty page." };
    }
  } else {
    return { ok: false, reason: "The website did not return an HTML page." };
  }

  const finalUrl = response.url || targetUrl;
  const html = rewriteProxiedHtml(decoded, finalUrl);
  setCached(key, html);
  return { ok: true, html };
}
