import "server-only";

import * as cheerio from "cheerio";

import { assertPublicUrl, fetchPublic, UnsafeUrlError } from "@/lib/crawl/ssrf";
import { db } from "@/lib/db";
import { safeMediaUrl } from "@/lib/flows/media";

const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_HTML_BYTES = 512 * 1024;
const FETCH_TIMEOUT_MS = 8_000;

export class LinkPreviewError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "LinkPreviewError";
    this.status = status;
  }
}

export type LinkPreviewData = {
  url: string;
  title: string;
  description: string;
  imageUrl: string;
  fetchedAt: string;
  cached: boolean;
};

function clean(value: string | undefined | null): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

async function readLimited(response: Response): Promise<string> {
  if (!response.body) return "";

  const reader = response.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;

  try {
    while (size < MAX_HTML_BYTES) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      parts.push(value);
      size += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }

  const merged = new Uint8Array(Math.min(size, MAX_HTML_BYTES));
  let offset = 0;
  for (const part of parts) {
    const take = Math.min(part.byteLength, merged.length - offset);
    merged.set(part.subarray(0, take), offset);
    offset += take;
    if (offset >= merged.length) break;
  }

  return new TextDecoder("utf-8").decode(merged);
}

function toPreview(
  url: string,
  title: string,
  description: string,
  imageUrl: string,
  fetchedAt: Date,
  cached: boolean,
): LinkPreviewData {
  return {
    url,
    title: title.slice(0, 200),
    description: description.slice(0, 500),
    imageUrl: imageUrl.slice(0, 2_000),
    fetchedAt: fetchedAt.toISOString(),
    cached,
  };
}

/**
 * Fetches Open Graph metadata server-side (SSRF guarded) and caches it in the
 * LinkPreview table. A stale cached row is used when the site is unreachable.
 */
export async function getLinkPreview(
  rawUrl: string,
  options: { refresh?: boolean } = {},
): Promise<LinkPreviewData> {
  const source = rawUrl.trim();
  if (!source) throw new LinkPreviewError("Enter a link first.");

  let url: URL;
  try {
    url = await assertPublicUrl(source);
  } catch (error) {
    if (error instanceof UnsafeUrlError) {
      throw new LinkPreviewError(error.message);
    }
    throw new LinkPreviewError("Enter a valid URL, e.g. https://example.com");
  }
  url.hash = "";
  const key = url.toString();

  const existing = await db.linkPreview.findUnique({ where: { url: key } });
  const fresh =
    existing &&
    Date.now() - existing.fetchedAt.getTime() < CACHE_TTL_MS &&
    !options.refresh;

  if (existing && fresh) {
    return toPreview(
      existing.url,
      existing.title ?? "",
      existing.description ?? "",
      existing.imageUrl ?? "",
      existing.fetchedAt,
      true,
    );
  }

  try {
    const response = await fetchPublic(
      url,
      {},
      {
        timeoutMs: FETCH_TIMEOUT_MS,
        maxRedirects: 3,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
      },
    );

    if (!response.ok) {
      throw new LinkPreviewError(
        `That page answered with ${response.status}. Check the URL.`,
      );
    }

    const contentType = (
      response.headers.get("content-type") ?? ""
    ).toLowerCase();
    if (
      contentType &&
      !contentType.includes("text/html") &&
      !contentType.includes("application/xhtml")
    ) {
      throw new LinkPreviewError("That link is not a web page.");
    }

    const html = await readLimited(response);
    const $ = cheerio.load(html);
    const baseUrl = response.url || key;

    const meta = (selector: string) =>
      clean($(selector).attr("content"));

    const title =
      meta('meta[property="og:title"]') ||
      meta('meta[name="twitter:title"]') ||
      clean($("title").first().text());
    const description =
      meta('meta[property="og:description"]') ||
      meta('meta[name="twitter:description"]') ||
      meta('meta[name="description"]');

    let imageUrl = "";
    const rawImage =
      meta('meta[property="og:image"]') ||
      meta('meta[name="twitter:image"]') ||
      meta('meta[property="og:image:url"]');
    if (rawImage) {
      try {
        imageUrl = safeMediaUrl(new URL(rawImage, baseUrl).toString()) ?? "";
      } catch {
        imageUrl = "";
      }
    }

    const fetchedAt = new Date();
    await db.linkPreview.upsert({
      where: { url: key },
      create: {
        url: key,
        title: title || null,
        description: description || null,
        imageUrl: imageUrl || null,
        fetchedAt,
      },
      update: {
        title: title || null,
        description: description || null,
        imageUrl: imageUrl || null,
        fetchedAt,
      },
    });

    return toPreview(key, title, description, imageUrl, fetchedAt, false);
  } catch (error) {
    if (existing) {
      return toPreview(
        existing.url,
        existing.title ?? "",
        existing.description ?? "",
        existing.imageUrl ?? "",
        existing.fetchedAt,
        true,
      );
    }
    if (error instanceof LinkPreviewError) throw error;
    throw new LinkPreviewError(
      "Could not load a preview for that link. You can fill it in yourself.",
      422,
    );
  }
}
