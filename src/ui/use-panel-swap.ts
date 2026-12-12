import { useEffect, useState } from "react";
import type { LeftTab } from "../state/preferences.ts";
import { loadBestiary, loadItemPanels } from "./prepare.ts";

// Keep the readable panel while the requested one acquires its module and first rows.
export function usePanelSwap(request: LeftTab, open: boolean, waiting: boolean) {
  const [current, setCurrent] = useState(request);
  const [loaded, setLoaded] = useState<Partial<Record<LeftTab, boolean>>>({});
  const load =
    request === "items" ? loadItemPanels : request === "bestiary" ? loadBestiary : undefined;
  const needsCode = open && load !== undefined && !loaded[request];
  useEffect(() => {
    if (!needsCode || load === undefined) return;
    const done = () => setLoaded((previous) => ({ ...previous, [request]: true }));
    // Let the lazy component deliver import errors to the route boundary.
    void load().then(done, done);
  }, [needsCode, load, request]);
  if (current !== request && (!open || (!needsCode && !waiting))) setCurrent(request);
  return current;
}
