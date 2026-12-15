import {
  DEFAULT_GIPHY_QUERY,
  GIPHY_RESULT_LIMIT,
  type GiphyResult,
  type GiphySearchPage,
} from "@/lib/flows/giphy";

const GIPHY_SEARCH_URL = "https://api.giphy.com/v1/gifs/search";
/**
 * Giphy's public beta key keeps the picker usable in local development; set
 * GIPHY_API_KEY to use your own production key.
 */
const PUBLIC_BETA_KEY = "dc6zaTOxFJmzC";

export class GiphyError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "GiphyError";
    this.status = status;
  }
}

type GiphyImage = {
  url?: string;
  width?: string;
  height?: string;
};

type GiphyItem = {
  id?: string;
  title?: string;
  images?: Record<string, GiphyImage | undefined>;
};

function httpsUrl(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

export async function searchGiphy(
  query: string,
  offset = 0,
): Promise<GiphySearchPage> {
  const q = query.trim().slice(0, 100) || DEFAULT_GIPHY_QUERY;
  const apiKey = (process.env.GIPHY_API_KEY ?? "").trim() || PUBLIC_BETA_KEY;
  const safeOffset =
    Number.isFinite(offset) && offset > 0 ? Math.floor(offset) : 0;

  const url = new URL(GIPHY_SEARCH_URL);
  url.searchParams.set("api_key", apiKey);
  url.searchParams.set("q", q);
  url.searchParams.set("limit", String(GIPHY_RESULT_LIMIT));
  url.searchParams.set("offset", String(safeOffset));
  url.searchParams.set("rating", "pg-13");
  url.searchParams.set("lang", "en");

  let response: Response;
  try {
    response = await fetch(url, {
      signal: AbortSignal.timeout(8000),
      next: { revalidate: 300 },
    });
  } catch {
    throw new GiphyError(
      "Could not reach Giphy. Check your connection and try again.",
      502,
    );
  }

  if (!response.ok) {
    if (response.status === 401 || response.status === 403) {
      throw new GiphyError(
        "Giphy rejected the API key. Check GIPHY_API_KEY in .env.",
        502,
      );
    }
    if (response.status === 429) {
      throw new GiphyError(
        "Giphy is rate limiting requests. Try again in a moment.",
        429,
      );
    }
    throw new GiphyError("Giphy search failed. Please try again.", 502);
  }

  const data = (await response.json().catch(() => ({}))) as {
    data?: GiphyItem[];
    pagination?: {
      total_count?: number;
      count?: number;
      offset?: number;
    };
  };

  const items = Array.isArray(data.data) ? data.data : [];
  const results: GiphyResult[] = [];
  for (const item of items) {
    const images = item.images ?? {};
    const full =
      httpsUrl(images.downsized_medium?.url) ??
      httpsUrl(images.downsized?.url) ??
      httpsUrl(images.original?.url) ??
      httpsUrl(images.fixed_height?.url);
    const preview =
      httpsUrl(images.fixed_height_small?.url) ??
      httpsUrl(images.fixed_width_small?.url) ??
      httpsUrl(images.fixed_height_downsampled?.url) ??
      full;
    if (!full || !preview || !item.id) continue;
    results.push({
      id: item.id,
      title: (item.title ?? "").trim() || "GIF",
      url: full,
      previewUrl: preview,
    });
  }

  const received = items.length;
  const nextOffset = safeOffset + received;
  const totalCount = data.pagination?.total_count;
  const total =
    typeof totalCount === "number" && Number.isFinite(totalCount)
      ? totalCount
      : null;
  const hasMore =
    received > 0 &&
    (total !== null ? nextOffset < total : received >= GIPHY_RESULT_LIMIT);

  return {
    results,
    offset: safeOffset,
    nextOffset,
    hasMore,
  };
}
