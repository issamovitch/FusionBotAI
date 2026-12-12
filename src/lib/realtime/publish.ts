import "server-only";

import {
  realtimeApiEndpoint,
  realtimeSettings,
} from "@/lib/realtime/config";

export type RealtimePublication = {
  channel: string;
  data: unknown;
};

type CentrifugoError = {
  error?: { code?: number; message?: string };
};

const PUBLISH_TIMEOUT_MS = 2000;

function logFailure(detail: string) {
  console.warn(`[realtime] publish skipped: ${detail}`);
}

/**
 * Sends one or more publications to Centrifugo.
 *
 * Real-time delivery is best-effort: the caller has already persisted the
 * message, so a missing/reachable realtime server must never break the
 * request. Every error is swallowed and logged without secrets.
 */
export async function publishRealtime(
  publications: RealtimePublication[],
): Promise<void> {
  if (publications.length === 0) return;

  const settings = realtimeSettings();
  if (!settings.enabled) return;

  const batch = publications.length > 1;
  const url = realtimeApiEndpoint(settings.apiUrl, batch);

  const body = batch
    ? {
        commands: publications.map((publication) => ({
          publish: {
            channel: publication.channel,
            data: publication.data,
          },
        })),
      }
    : {
        method: "publish",
        params: {
          channel: publications[0].channel,
          data: publications[0].data,
        },
      };

  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-API-Key": settings.apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(PUBLISH_TIMEOUT_MS),
    });

    const payload = (await response
      .json()
      .catch(() => ({}))) as CentrifugoError & { replies?: CentrifugoError[] };

    if (!response.ok) {
      logFailure(`HTTP ${response.status}`);
      return;
    }

    const failures = (
      batch ? (payload.replies ?? []) : [payload]
    ).filter((reply) => reply?.error);

    if (failures.length > 0) {
      logFailure(
        failures
          .map((reply) => reply.error?.message || `code ${reply.error?.code}`)
          .join(", "),
      );
    }
  } catch (error) {
    logFailure(error instanceof Error ? error.message : "unknown error");
  }
}
