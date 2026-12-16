/**
 * Allowed embedding domains for the widget.
 *
 * Empty list = allowed everywhere (legacy behavior). Entries are hostnames
 * such as `example.com` or wildcards such as `*.example.com`. localhost and
 * our own pages (dashboard preview, magic links, QR pages) are always allowed.
 */

export const MAX_ALLOWED_DOMAINS = 100;
export const DOMAIN_BLOCKED_MESSAGE =
  "This chatbot is not allowed to run on this website.";
export const CHATBOT_INACTIVE_MESSAGE = "This chatbot is currently inactive.";

const HOST_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

export function normalizeDomainEntry(raw: string): string | null {
  let value = raw.trim().toLowerCase();
  if (!value) return null;

  let wildcard = false;
  if (value.startsWith("*.")) {
    wildcard = true;
    value = value.slice(2);
  }
  if (!value) return null;
  if (LOCAL_HOSTS.has(value)) {
    return wildcard ? null : value;
  }

  // Accept pasted URLs, host:port and plain hostnames.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      value = new URL(value).host;
    } catch {
      return null;
    }
  }
  value = value.split("/")[0]?.split("?")[0]?.split("#")[0] ?? "";
  if (!value) return null;

  let host = value;
  try {
    host = new URL(`http://${value}`).hostname.toLowerCase();
  } catch {
    return null;
  }
  host = host.replace(/\.$/, "");
  if (!host) return null;
  if (LOCAL_HOSTS.has(host)) {
    return wildcard ? null : host;
  }
  if (host.includes(":")) return null;
  if (host.length > 253) return null;
  const labels = host.split(".");
  if (labels.some((label) => !HOST_LABEL.test(label))) return null;
  if (wildcard && labels.length < 2) return null;
  return wildcard ? `*.${host}` : host;
}

export function normalizeAllowedDomains(input: unknown): string[] {
  let entries: unknown[] = [];
  if (Array.isArray(input)) {
    entries = input;
  } else if (typeof input === "string") {
    entries = input.split(/[\n,]+/);
  }
  const output: string[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (typeof entry !== "string") continue;
    const normalized = normalizeDomainEntry(entry);
    if (!normalized || seen.has(normalized)) continue;
    seen.add(normalized);
    output.push(normalized);
    if (output.length >= MAX_ALLOWED_DOMAINS) break;
  }
  return output;
}

export function hostMatchesDomain(hostname: string, entry: string): boolean {
  const host = hostname.trim().toLowerCase();
  const pattern = entry.trim().toLowerCase();
  if (!host || !pattern) return false;
  if (pattern.startsWith("*.")) {
    const base = pattern.slice(2);
    return host.endsWith(`.${base}`) && host !== base;
  }
  return host === pattern;
}

export function isLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return LOCAL_HOSTS.has(host) || host.endsWith(".localhost");
}

function parseHttpUrl(value: string | null | undefined): URL | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url;
  } catch {
    return null;
  }
}

function appOrigins(request: Request): Set<string> {
  const origins = new Set<string>();
  const direct = parseHttpUrl(request.url);
  if (direct) origins.add(direct.origin);

  const host = (
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    ""
  )
    .split(",")[0]
    ?.trim();
  if (host) {
    const protoHeader = request.headers.get("x-forwarded-proto");
    const proto = protoHeader
      ? protoHeader.split(",")[0]?.trim() ?? "https"
      : host.includes("localhost") || host.startsWith("127.")
        ? "http"
        : "https";
    const app = parseHttpUrl(`${proto}://${host}`);
    if (app) origins.add(app.origin);
  }

  const envUrl = parseHttpUrl(process.env.APP_URL?.trim());
  if (envUrl) origins.add(envUrl.origin);
  return origins;
}

export type EmbedCheckInput = {
  allowedDomains: unknown;
  request: Request;
  /** Origin of the page hosting the iframe/widget, when known by the client. */
  embedOrigin?: string | null;
};

/**
 * Checks whether a widget/chat request comes from an allowed page.
 * Empty list allows every origin. localhost and our own pages are always ok.
 */
export function isEmbedAllowed({
  allowedDomains,
  request,
  embedOrigin,
}: EmbedCheckInput): boolean {
  const domains = normalizeAllowedDomains(allowedDomains);
  if (domains.length === 0) return true;

  const explicit = typeof embedOrigin === "string" ? embedOrigin.trim() : "";
  const candidate = explicit
    ? parseHttpUrl(explicit)
    : parseHttpUrl(
        request.headers.get("origin") ??
          request.headers.get("referer") ??
          "",
      );

  if (!candidate) return false;
  if (isLocalHost(candidate.hostname)) return true;
  if (appOrigins(request).has(candidate.origin)) return true;
  return domains.some((entry) =>
    hostMatchesDomain(candidate.hostname, entry),
  );
}
