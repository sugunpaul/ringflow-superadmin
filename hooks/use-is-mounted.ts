"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** Returns true only on the client after hydration, false during SSR. */
export function useIsMounted(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
