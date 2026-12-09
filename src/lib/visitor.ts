import { UAParser } from "ua-parser-js";

/** Request metadata for visitor contacts. Never used as an identifier. */
export function clientIp(request: Request): string | null {
  const forwarded = request.headers.get("x-forwarded-for");
  const raw =
    forwarded?.split(",")[0]?.trim() || request.headers.get("x-real-ip");
  return raw ? raw.slice(0, 64) : null;
}

export function clientCountry(request: Request): string | null {
  const raw =
    request.headers.get("x-vercel-ip-country") ??
    request.headers.get("cf-ipcountry") ??
    "";
  const code = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(code) ? code : null;
}

export function clientUserAgent(request: Request): string | null {
  return request.headers.get("user-agent")?.slice(0, 512) ?? null;
}

/**
 * Primary language from the visitor's browser, as a two-letter code.
 * Falls back to English.
 */
export function clientLanguage(request: Request): string {
  const header = request.headers.get("accept-language") ?? "";
  const first = header.split(",")[0]?.trim() ?? "";
  const code = first.split(";")[0]?.split("-")[0]?.toLowerCase() ?? "";
  return /^[a-z]{2}$/.test(code) ? code : "en";
}

export type ParsedUserAgent = {
  browser: string | null;
  browserVersion: string | null;
  platform: string | null;
  platformVersion: string | null;
  device: string | null;
  isMobile: boolean;
  isTablet: boolean;
  isDesktop: boolean;
};

export function parseUserAgent(request: Request): ParsedUserAgent {
  const raw = request.headers.get("user-agent") ?? "";
  const result = new UAParser(raw).getResult();
  const type = result.device.type;

  return {
    browser: result.browser.name ?? null,
    browserVersion: result.browser.version ?? null,
    platform: result.os.name ?? null,
    platformVersion: result.os.version ?? null,
    device: result.device.model ?? result.device.vendor ?? type ?? null,
    isMobile: type === "mobile",
    isTablet: type === "tablet",
    isDesktop: !type,
  };
}

export const VISITOR_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/;
export const CHANNEL_PATTERN = /^[a-z][a-z0-9_-]{0,19}$/;

export function normalizeChannel(value: unknown): string {
  const channel = typeof value === "string" ? value.trim().toLowerCase() : "";
  return CHANNEL_PATTERN.test(channel) ? channel : "web";
}
