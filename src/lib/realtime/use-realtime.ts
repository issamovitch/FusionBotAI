"use client";

import { Centrifuge } from "centrifuge";
import { useEffect, useRef, useState } from "react";

import type { RealtimeEvent, RealtimeTokenResponse } from "@/lib/realtime/types";

export type RealtimeStatus = "offline" | "connecting" | "online";

/**
 * Connects to Centrifugo and forwards publications to `onEvent`.
 *
 * The connection token is minted by our own API route and carries the exact
 * channel list the caller may receive; the client never subscribes on its own.
 * When realtime is not configured (or the server is unreachable) the hook
 * stays silent — the page keeps working through normal HTTP calls.
 */
export function useRealtime({
  tokenUrl,
  enabled = true,
  onEvent,
}: {
  tokenUrl: string | null;
  enabled?: boolean;
  onEvent: (event: RealtimeEvent) => void;
}): { status: RealtimeStatus } {
  const handlerRef = useRef(onEvent);

  const [status, setStatus] = useState<RealtimeStatus>("offline");

  useEffect(() => {
    handlerRef.current = onEvent;
  }, [onEvent]);

  useEffect(() => {
    if (!enabled || !tokenUrl) return;

    let disposed = false;
    let client: Centrifuge | null = null;

    async function fetchToken(): Promise<RealtimeTokenResponse | null> {
      try {
        const response = await fetch(tokenUrl as string, {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (!response.ok) return null;
        return (await response.json()) as RealtimeTokenResponse;
      } catch {
        return null;
      }
    }

    void (async () => {
      const first = await fetchToken();
      if (disposed || !first?.token || !first.url) return;

      client = new Centrifuge(first.url, {
        token: first.token,
        getToken: async () => {
          const next = await fetchToken();
          if (!next?.token) throw new Error("Realtime token unavailable");
          return next.token;
        },
      });

      client.on("connecting", () => {
        if (!disposed) setStatus("connecting");
      });
      client.on("connected", () => {
        if (!disposed) setStatus("online");
      });
      client.on("disconnected", () => {
        if (!disposed) setStatus("offline");
      });
      client.on("publication", (context) => {
        const event = context.data as RealtimeEvent | undefined;
        if (!event || typeof event !== "object" || !("type" in event)) return;
        handlerRef.current(event);
      });

      client.connect();
    })();

    return () => {
      disposed = true;
      client?.disconnect();
      client = null;
    };
  }, [tokenUrl, enabled]);

  return { status: enabled && tokenUrl ? status : "offline" };
}
