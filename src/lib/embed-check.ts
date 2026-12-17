import "server-only";

import { fetchPublic } from "@/lib/crawl/ssrf";

export type EmbedCheck = {
  embeddable: boolean;
  /** Short plain-language reason shown in the blocked placeholder. */
  reason?: string;
};

const PLAIN_REQUEST_HEADERS = {
  "user-agent": "GuzzleHttp/7",
  accept: "*/*",
} as const;

/**
 * Checks whether a target website blocks being shown in an iframe.
 * Same detection as the original 2024 demo: any X-Frame-Options header, or a
 * Content-Security-Policy header containing frame-ancestors. Probe failures
 * (network, SSRF guard, timeout) return embeddable so the browser can still
 * try to load the page directly.
 */
export async function checkEmbeddable(
  targetUrl: string,
): Promise<EmbedCheck> {
  let response: Response;
  try {
    response = await fetchPublic(
      targetUrl,
      { method: "GET", headers: PLAIN_REQUEST_HEADERS },
      {
        timeoutMs: 10_000,
        maxRedirects: 3,
        accept: "*/*",
      },
    );
  } catch {
    return { embeddable: true };
  }

  await response.body?.cancel().catch(() => undefined);

  if (response.headers.has("x-frame-options")) {
    return {
      embeddable: false,
      reason:
        "The website blocks being shown inside another page (X-Frame-Options).",
    };
  }

  const csp = response.headers.get("content-security-policy") ?? "";
  if (csp.toLowerCase().includes("frame-ancestors")) {
    return {
      embeddable: false,
      reason:
        "The website's Content-Security-Policy does not allow it to be shown inside another page.",
    };
  }

  return { embeddable: true };
}
