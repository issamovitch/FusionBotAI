import "server-only";

import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import * as cheerio from "cheerio";

import {
  EMPTY_PREVIEW,
  isBlockedHostname,
  isPrivateAddress,
  mergePreview,
  previewComplete,
  type LinkPreviewData,
} from "@/lib/blocks/preview";
import type { WorkflowBlock } from "@/lib/blocks/schema";
import { isHttpUrl } from "@/lib/blocks/schema";
import { db } from "@/lib/db";

/** Previews older than this are refreshed on the next message. */
const CACHE_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const FETCH_TIMEOUT_MS = 6000;
const MAX_HTML_BYTES = 300_000;
const MAX_REDIRECTS = 3;
/** One message can never trigger more than this many third-party fetches. */
const MAX_FETCHES_PER_MESSAGE = 3;

type CachedPreview = {
  preview: LinkPreviewData;
  stale: boolean;
};

/**
 * Resolves the host and rejects the URL when any answer is a private,
 * loopback, link-local or reserved address. Called for the first URL and again
 * for every redirect, so a public host cannot bounce us into the intranet.
 */
async function publicUrl(raw: string): Promise<URL | null> {
  if (!isHttpUrl(raw)) return null;

  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  if (url.username || url.password) return null;

  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isBlockedHostname(host)) return null;

  if (isIP(host)) {
    return isPrivateAddress(host) ? null : url;
  }

  let addresses: { address: string; family: number }[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    return null;
  }
  // Conservative: one private answer is enough to refuse the host.
  if (
    !Array.isArray(addresses) ||
    addresses.length === 0 ||
    addresses.some((entry) => isPrivateAddress(entry.address))
  ) {
    return null;
  }

  return url;
}

function clean(value: string | undefined, max: number): string | null {
  if (!value) return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, max) : null;
}

function absoluteImage(raw: string | undefined, base: string): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw, base);
    return isHttpUrl(url.toString()) ? url.toString() : null;
  } catch {
    return null;
  }
}

async function readLimitedHtml(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let received = 0;
  let html = "";

  try {
    while (received < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      html += decoder.decode(value, { stream: true });
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }

  return html + decoder.decode();
}

async function fetchHtml(
  rawUrl: string,
): Promise<{ html: string; base: string } | null> {
  let current = rawUrl;

  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const url = await publicUrl(current);
    if (!url) return null;

    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      headers: {
        "User-Agent":
          "FusionBot-LinkPreview/1.0 (+https://fusionbotai.com; link preview)",
        Accept: "text/html,application/xhtml+xml",
      },
    });

    if (response.status >= 300 && response.status < 400) {
      await response.body?.cancel().catch(() => undefined);
      const location = response.headers.get("location");
      if (!location || redirects === MAX_REDIRECTS) return null;

      try {
        current = new URL(location, url).toString();
      } catch {
        return null;
      }
      continue;
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const contentType = response.headers.get("content-type") ?? "";
    if (!/text\/html|application\/xhtml\+xml/i.test(contentType)) {
      await response.body?.cancel().catch(() => undefined);
      return null;
    }

    const html = await readLimitedHtml(response);
    return html ? { html, base: url.toString() } : null;
  }

  return null;
}

async function fetchPreview(rawUrl: string): Promise<LinkPreviewData | null> {
  const page = await fetchHtml(rawUrl);
  if (!page) return null;

  const $ = cheerio.load(page.html);
  const meta = (...names: string[]): string | undefined => {
    for (const name of names) {
      const value =
        $(`meta[property="${name}"]`).first().attr("content") ??
        $(`meta[name="${name}"]`).first().attr("content");
      if (value?.trim()) return value;
    }
    return undefined;
  };

  const title = clean(
    meta("og:title", "twitter:title") ?? $("title").first().text(),
    200,
  );
  const description = clean(
    meta("og:description", "twitter:description", "description"),
    600,
  );
  const imageUrl = absoluteImage(
    meta("og:image", "twitter:image", "twitter:image:src"),
    page.base,
  );

  if (!title && !description && !imageUrl) return null;
  return { title, description, imageUrl };
}

async function cachedPreview(rawUrl: string): Promise<CachedPreview | null> {
  try {
    const row = await db.linkPreview.findUnique({
      where: { url: rawUrl },
      select: {
        title: true,
        description: true,
        imageUrl: true,
        fetchedAt: true,
      },
    });
    if (!row) return null;

    return {
      preview: {
        title: row.title,
        description: row.description,
        imageUrl: row.imageUrl,
      },
      stale: Date.now() - row.fetchedAt.getTime() >= CACHE_TTL_MS,
    };
  } catch {
    return null;
  }
}

async function storePreview(
  rawUrl: string,
  preview: LinkPreviewData,
): Promise<void> {
  try {
    const now = new Date();
    await db.linkPreview.upsert({
      where: { url: rawUrl },
      create: { url: rawUrl, ...preview, fetchedAt: now },
      update: { ...preview, fetchedAt: now },
    });
  } catch {
    // The cache is an optimisation; a broken cache must never fail the chat.
  }
}

/**
 * Fills in link blocks from the database cache only. No network access, so the
 * reply can be saved and sent immediately.
 */
export async function applyCachedLinkPreviews(
  blocks: WorkflowBlock[],
): Promise<WorkflowBlock[]> {
  const output: WorkflowBlock[] = [];

  for (const block of blocks) {
    if (block.type !== "link" || previewComplete(block)) {
      output.push(block);
      continue;
    }

    const cached = await cachedPreview(block.url);
    output.push(mergePreview(block, cached?.preview));
  }

  return output;
}

/**
 * Fetches the previews that are still missing (at most 3 per message), caches
 * them and returns the enriched blocks. Intended to run after the response has
 * been sent, never on the hot path.
 */
export async function hydrateLinkPreviews(
  blocks: WorkflowBlock[],
): Promise<WorkflowBlock[]> {
  const output: WorkflowBlock[] = [];
  let fetches = 0;

  for (const block of blocks) {
    if (block.type !== "link") {
      output.push(block);
      continue;
    }

    const cached = await cachedPreview(block.url);

    // Fresh cached data is enough, whether complete or not.
    if (cached && !cached.stale) {
      output.push(mergePreview(block, cached.preview));
      continue;
    }

    // Fully authored links never need a third-party request.
    if (previewComplete(block)) {
      output.push(block);
      continue;
    }

    if (fetches >= MAX_FETCHES_PER_MESSAGE) {
      output.push(mergePreview(block, cached?.preview));
      continue;
    }
    fetches += 1;

    try {
      const fresh = await fetchPreview(block.url);
      if (!fresh) {
        output.push(mergePreview(block, cached?.preview));
        continue;
      }

      await storePreview(block.url, fresh);
      output.push(mergePreview(block, fresh));
    } catch {
      // A broken third-party page must never break the message.
      output.push(mergePreview(block, cached?.preview ?? EMPTY_PREVIEW));
    }
  }

  return output;
}
