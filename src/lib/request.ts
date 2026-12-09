type Entry = { count: number; resetAt: number };

const globalForLimiter = globalThis as unknown as {
  fbRateLimitStore: Map<string, Entry> | undefined;
};

const store =
  globalForLimiter.fbRateLimitStore ?? new Map<string, Entry>();
globalForLimiter.fbRateLimitStore = store;

/**
 * Small in-memory fixed-window limiter. Good enough for a single Node process;
 * swap for Redis if the app is ever scaled to multiple instances.
 */
export function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): { ok: boolean; retryAfterSeconds: number } {
  const now = Date.now();
  const entry = store.get(key);

  if (store.size > 10_000) {
    for (const [k, v] of store) {
      if (v.resetAt <= now) store.delete(k);
    }
  }

  if (!entry || entry.resetAt <= now) {
    store.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSeconds: 0 };
  }

  if (entry.count >= limit) {
    return {
      ok: false,
      retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000),
    };
  }

  entry.count += 1;
  return { ok: true, retryAfterSeconds: 0 };
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0]!.trim();
  return request.headers.get("x-real-ip") || "unknown";
}
