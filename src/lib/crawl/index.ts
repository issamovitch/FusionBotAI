import { canonicalHost, extractPage } from "./extract";
import { loadRobots } from "./robots";
import { assertPublicUrl, fetchPublic } from "./ssrf";

/**
 * BFS crawler for one site. Follows same-site links only, respects robots.txt,
 * caps each page at 15s and the whole crawl at `maxPages` pages.
 */

export type CrawlPage = {
  url: string;
  title: string;
  text: string;
};

export type CrawlOptions = {
  maxPages?: number;
  concurrency?: number;
  perPageTimeoutMs?: number;
  onProgress?: (info: {
    crawled: number;
    discovered: number;
  }) => void | Promise<void>;
};

const MAX_HTML_BYTES = 3 * 1024 * 1024;
const MAX_FRONTIER = 400;
const MIN_PAGE_TEXT = 120;

async function readLimited(response: Response, maxBytes: number): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;

  try {
    while (size < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      parts.push(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  const merged = new Uint8Array(Math.min(size, maxBytes));
  let offset = 0;
  for (const part of parts) {
    const take = Math.min(part.byteLength, merged.length - offset);
    merged.set(part.subarray(0, take), offset);
    offset += take;
    if (offset >= merged.length) break;
  }

  return new TextDecoder("utf-8").decode(merged);
}

export async function crawlSite(
  startUrl: string,
  options: CrawlOptions = {},
): Promise<CrawlPage[]> {
  const maxPages = Math.min(Math.max(1, options.maxPages ?? 30), 50);
  const concurrency = Math.min(Math.max(1, options.concurrency ?? 3), 6);
  const timeoutMs = options.perPageTimeoutMs ?? 15_000;

  const start = await assertPublicUrl(startUrl);
  start.hash = "";
  const siteHost = canonicalHost(start.hostname);
  const robots = await loadRobots(start);

  const frontier: string[] = [start.toString()];
  const seen = new Set(frontier);
  const pages: CrawlPage[] = [];

  async function fetchPage(
    rawUrl: string,
  ): Promise<{ page: CrawlPage | null; links: string[] }> {
    const url = new URL(rawUrl);

    if (!robots.isAllowed(url.pathname + url.search)) {
      return { page: null, links: [] };
    }

    let response: Response;
    try {
      response = await fetchPublic(url, {}, { timeoutMs });
    } catch {
      // One dead page must not fail the whole crawl.
      return { page: null, links: [] };
    }

    if (!response.ok) {
      await response.body?.cancel().catch(() => {});
      return { page: null, links: [] };
    }

    const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
    if (
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml+xml")
    ) {
      await response.body?.cancel().catch(() => {});
      return { page: null, links: [] };
    }

    const html = await readLimited(response, MAX_HTML_BYTES);
    if (!html) return { page: null, links: [] };

    const extracted = extractPage(html, url.toString(), siteHost);
    const page: CrawlPage | null =
      extracted.text.length >= MIN_PAGE_TEXT
        ? { url: url.toString(), title: extracted.title, text: extracted.text }
        : null;

    return { page, links: extracted.links };
  }

  while (frontier.length > 0 && pages.length < maxPages) {
    const batch = frontier.splice(0, concurrency);
    const results = await Promise.all(batch.map((url) => fetchPage(url)));

    for (const result of results) {
      if (result.page && pages.length < maxPages) {
        pages.push(result.page);
        await options.onProgress?.({
          crawled: pages.length,
          discovered: seen.size,
        });
      }

      for (const link of result.links) {
        if (seen.size >= MAX_FRONTIER) break;
        if (seen.has(link)) continue;
        seen.add(link);
        frontier.push(link);
      }
    }
  }

  return pages;
}
