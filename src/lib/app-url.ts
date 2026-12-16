/** Public origin of the app, always derived from APP_URL. */
export function appBaseUrl(): string {
  const raw = process.env.APP_URL?.trim();
  return (raw || "http://localhost:3000").replace(/\/+$/, "");
}

/** Stripe webhooks require a public HTTPS endpoint. */
export function appUrlIsHttps(): boolean {
  try {
    return new URL(appBaseUrl()).protocol === "https:";
  } catch {
    return false;
  }
}
