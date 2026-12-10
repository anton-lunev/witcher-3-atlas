import { useSyncExternalStore } from "react";

// docs/ui.md section 9.1: the CSS variants `sheet` and `side` use the same queries.
export type Layout = "desktop" | "side" | "sheet";
const DESKTOP = "(min-width: 64rem)";
const TURNED = "(orientation: landscape)";

export function currentLayout(): Layout {
  if (matchMedia(DESKTOP).matches) return "desktop";
  return matchMedia(TURNED).matches ? "side" : "sheet";
}

function subscribe(change: () => void): () => void {
  const lists = [matchMedia(DESKTOP), matchMedia(TURNED)];
  for (const list of lists) list.addEventListener("change", change);
  return () => {
    for (const list of lists) list.removeEventListener("change", change);
  };
}

export const useLayout = (): Layout => useSyncExternalStore(subscribe, currentLayout);
