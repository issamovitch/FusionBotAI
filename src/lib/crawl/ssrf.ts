import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

/**
 * SSRF guard for the crawler.
 *
 * Every URL the crawler fetches (including each redirect hop) must be http(s)
 * and must resolve to a public address. Anything pointing at the local machine,
 * a private network, link-local/metadata addresses or loopback is rejected.
 *
 * Note: DNS is checked before the request. A hostile DNS server could still
 * change the answer between the check and the connection (DNS rebinding);
 * that risk is documented in the README and acceptable for this MVP.
 */

export const CRAWLER_USER_AGENT =
  "FusionBotAI/0.1 (+https://app.fusionbotai.com; site crawler)";

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UnsafeUrlError";
  }
}

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata",
  "metadata.google.internal",
]);

const BLOCKED_HOST_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

const PRIVATE_IPV4_RANGES: [string, number][] = [
  // [first octets as prefix string, prefix bits]
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local + cloud metadata (169.254.169.254)
  ["172.16.0.0", 12],
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.168.0.0", 16],
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + 255.255.255.255
];

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = value * 256 + octet;
  }
  return value;
}

function isBlockedIpv4(ip: string): boolean {
  const value = ipv4ToInt(ip);
  if (value === null) return true;

  for (const [network, bits] of PRIVATE_IPV4_RANGES) {
    const base = ipv4ToInt(network);
    if (base === null) continue;
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    if ((value & mask) === (base & mask)) return true;
  }
  return false;
}

function isBlockedIpv6(raw: string): boolean {
  let ip = raw.trim().toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) ip = ip.slice(1, -1);
  const zone = ip.indexOf("%");
  if (zone !== -1) ip = ip.slice(0, zone);

  if (ip === "::" || ip === "::1") return true;

  // IPv4-mapped, dotted form: ::ffff:127.0.0.1
  const mappedDotted = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mappedDotted) return isBlockedIpv4(mappedDotted[1]);

  // IPv4-compatible (deprecated): ::127.0.0.1
  const compatible = /^::(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (compatible) return isBlockedIpv4(compatible[1]);

  // IPv4-mapped, hex form: ::ffff:7f00:1
  if (ip.startsWith("::ffff:")) {
    const parts = ip.slice("::ffff:".length).split(":");
    if (parts.length === 2 && /^[0-9a-f]{1,4}$/.test(parts[0]) && /^[0-9a-f]{1,4}$/.test(parts[1])) {
      const hi = parseInt(parts[0], 16);
      const lo = parseInt(parts[1], 16);
      return isBlockedIpv4(`${hi >> 8}.${hi & 0xff}.${lo >> 8}.${lo & 0xff}`);
    }
  }

  const firstHextet = parseInt(ip.split(":")[0] || "0", 16);
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique local
  if ((firstHextet & 0xff00) === 0xff00) return true; // ff00::/8 multicast

  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isBlockedIpv4(ip);
  if (version === 6) return isBlockedIpv6(ip);
  return true;
}

/**
 * Validates that a URL is safe to fetch from the server and returns it.
 * Throws UnsafeUrlError with a user-facing message otherwise.
 */
export async function assertPublicUrl(candidate: string | URL): Promise<URL> {
  let url: URL;
  try {
    url = candidate instanceof URL ? new URL(candidate.toString()) : new URL(candidate.trim());
  } catch {
    throw new UnsafeUrlError("Enter a valid URL, e.g. https://example.com");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UnsafeUrlError("Only http:// and https:// URLs can be crawled.");
  }
  if (url.username || url.password) {
    throw new UnsafeUrlError("URLs with a username or password are not allowed.");
  }

  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  if (!host) throw new UnsafeUrlError("Enter a valid URL, e.g. https://example.com");
  if (BLOCKED_HOSTNAMES.has(host) || BLOCKED_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    throw new UnsafeUrlError("That URL points to a local or internal address.");
  }

  if (isIP(host)) {
    if (isBlockedIp(host)) {
      throw new UnsafeUrlError("That URL points to a private or internal address.");
    }
    return url;
  }

  let addresses: { address: string }[];
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError("That hostname could not be resolved.");
  }
  if (!addresses.length) throw new UnsafeUrlError("That hostname could not be resolved.");
  if (addresses.some((entry) => isBlockedIp(entry.address))) {
    throw new UnsafeUrlError("That URL resolves to a private or internal address.");
  }

  return url;
}

const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);

/**
 * fetch() wrapper that re-validates every redirect target with assertPublicUrl
 * and applies a per-request timeout.
 */
export async function fetchPublic(
  url: URL | string,
  init: RequestInit = {},
  options: { timeoutMs?: number; maxRedirects?: number; accept?: string } = {},
): Promise<Response> {
  const timeoutMs = options.timeoutMs ?? 15_000;
  const maxRedirects = options.maxRedirects ?? 5;
  let current = await assertPublicUrl(url);

  const headers = new Headers(init.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", CRAWLER_USER_AGENT);
  if (!headers.has("accept")) {
    headers.set("accept", options.accept ?? "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8");
  }

  for (let redirectCount = 0; redirectCount <= maxRedirects; redirectCount += 1) {
    const response = await fetch(current, {
      ...init,
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (!REDIRECT_STATUSES.has(response.status)) return response;

    const location = response.headers.get("location");
    if (!location) return response;

    await response.body?.cancel().catch(() => {});
    current = await assertPublicUrl(new URL(location, current).toString());
  }

  throw new Error("Too many redirects while fetching that page.");
}
