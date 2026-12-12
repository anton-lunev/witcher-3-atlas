import { useSyncExternalStore } from "react";

const noSubscription = () => () => {};

// False on the server and while hydrating, true from then on: what the server cannot know (the map,
// the viewport, stored preferences) waits for it, so the first browser render matches the HTML.
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}
