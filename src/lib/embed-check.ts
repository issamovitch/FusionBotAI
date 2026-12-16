import "server-only";

import { fetchPublic } from "@/lib/crawl/ssrf";

export type EmbedCheck = {
  embeddable: boolean;
  /** Short plain-language reason shown in the blocked placeholder. */
  reason?: string;
};

function parseOrigin(value: string): URL | null {
  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function xFrameOptionsBlocks(value: string, targetUrl: string, appOrigin: string): boolean {
  const lower = value.toLowerCase();
  if (lower.includes("deny")) return true;
  if (!lower.includes("sameorigin")) return false;
  const target = parseOrigin(targetUrl);
  const app = parseOrigin(appOrigin);
  return !(target && app && target.origin === app.origin);
}

function sourceMatchesApp(token: string, targetUrl: string, appOrigin: string): boolean {
  const app = parseOrigin(appOrigin);
  if (!app) return false;
  const lower = token.trim().toLowerCase();
  if (!lower) return false;
  if (lower === "*") return true;
  if (lower === "'none'") return false;
  if (lower === "'self'") {
    const target = parseOrigin(targetUrl);
    return Boolean(target && target.origin === app.origin);
  }
  if (lower === "http:" || lower === "https:") {
    return app.protocol === lower;
  }
  if (lower === "data:" || lower === "blob:") return false;

  // Host source such as https://example.com, *.example.com or example.com:3000.
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(lower)
    ? lower
    : `https://${lower}`;
  let source: URL;
  try {
    source = new URL(withScheme);
  } catch {
    return false;
  }

  const tokenHost = source.hostname.replace(/^\*\./, "");
  const appHost = app.hostname.toLowerCase();
  const hostMatches = source.hostname.startsWith("*.")
    ? appHost === tokenHost || appHost.endsWith(`.${tokenHost}`)
    : appHost === tokenHost;
  if (!hostMatches) return false;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(lower) && source.protocol !== app.protocol) {
    return false;
  }
  if (source.port && source.port !== app.port) return false;
  return true;
}

function frameAncestorsBlocks(csp: string, targetUrl: string, appOrigin: string): boolean {
  const directives = csp
    .split(";")
    .map((directive) => directive.trim())
    .filter(Boolean);
  for (const directive of directives) {
    const [name, ...tokens] = directive.split(/\s+/);
    if (name.toLowerCase() !== "frame-ancestors") continue;
    if (tokens.length === 0) return true;
    return !tokens.some((token) =>
      sourceMatchesApp(token, targetUrl, appOrigin),
    );
  }
  return false;
}

/**
 * Checks whether a target website allows being shown in an iframe on our app.
 * Probe failures (network, SSRF guard, timeout) return embeddable so the
 * browser can still try to load the page directly.
 */
export async function checkEmbeddable(
  targetUrl: string,
  appOrigin: string,
): Promise<EmbedCheck> {
  let response: Response;
  try {
    response = await fetchPublic(
      targetUrl,
      { method: "GET" },
      { timeoutMs: 8_000, maxRedirects: 4 },
    );
  } catch {
    return { embeddable: true };
  }

  await response.body?.cancel().catch(() => undefined);
  const finalUrl = response.url || targetUrl;

  const xFrameOptions = response.headers.get("x-frame-options");
  if (xFrameOptions && xFrameOptionsBlocks(xFrameOptions, finalUrl, appOrigin)) {
    return {
      embeddable: false,
      reason: `The website blocks being shown inside another page (X-Frame-Options: ${xFrameOptions.trim()}).`,
    };
  }

  const csp = response.headers.get("content-security-policy");
  if (csp && frameAncestorsBlocks(csp, finalUrl, appOrigin)) {
    return {
      embeddable: false,
      reason:
        "The website's Content-Security-Policy does not allow it to be shown inside another page.",
    };
  }

  return { embeddable: true };
}
