"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** Browser origin, or an empty string during server rendering/hydration. */
export function useOrigin(): string {
  return useSyncExternalStore(
    subscribe,
    () => window.location.origin,
    () => "",
  );
}
