import { useEffect, useState } from "react";
import type { LeftTab } from "../state/preferences.ts";
import { loadBestiary, loadItemPanels } from "./prepare.ts";

// Keep the readable panel while the requested one acquires its module and first rows.
export function usePanelSwap(request: LeftTab, open: boolean, waiting: boolean) {
  const [current, setCurrent] = useState(request);
  const [items, setItems] = useState<Awaited<ReturnType<typeof loadItemPanels>>>();
  const [bestiary, setBestiary] = useState<Awaited<ReturnType<typeof loadBestiary>>>();
  const [error, setError] = useState<unknown>();
  const needsItems = open && request === "items" && !items;
  const needsBestiary = open && request === "bestiary" && !bestiary;
  useEffect(() => {
    if (!needsItems && !needsBestiary) return;
    let active = true;
    const failed = (cause: unknown) => {
      if (active) setError(cause);
    };
    if (needsItems)
      void loadItemPanels().then((mod) => {
        if (active) setItems(mod);
      }, failed);
    else
      void loadBestiary().then((mod) => {
        if (active) setBestiary(mod);
      }, failed);
    return () => {
      active = false;
    };
  }, [needsItems, needsBestiary]);
  if (error !== undefined) throw error;
  if (current !== request && (!open || (!needsItems && !needsBestiary && !waiting)))
    setCurrent(request);
  // React.lazy can still suspend for a paint on an already imported module.
  return { current, ItemBrowser: items?.ItemBrowser, BestiaryBrowser: bestiary?.BestiaryBrowser };
}
