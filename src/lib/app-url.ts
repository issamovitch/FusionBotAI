/** Public origin of the app, always derived from APP_URL. */
export function appBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  return (raw || "http://localhost:3000").replace(/\/+$/, "");
}

/**
 * Public origin for Magic Link demo pages, derived from DEMO_URL.
 * Falls back to APP_URL when DEMO_URL is not configured.
 */
export function demoBaseUrl(): string {
  const raw = process.env.DEMO_URL?.trim() || appBaseUrl();
  try {
    return new URL(raw).origin;
  } catch {
    try {
      return new URL(appBaseUrl()).origin;
    } catch {
      return "http://127.0.0.1:3000";
    }
  }
}

/** Stripe webhooks require a public HTTPS endpoint. */
export function appUrlIsHttps(): boolean {
  try {
    return new URL(appBaseUrl()).protocol === "https:";
  } catch {
    return false;
  }
}
