import { useEffect, useState } from "react";
import type { LeftTab } from "../state/preferences.ts";
import { getLoadedFiltersTab, loadFiltersTab } from "./filters-loader.ts";
import { loadBestiary, loadGuide, loadGwent, loadJournal } from "./panel-loaders.ts";
import { loadItemPanels } from "./prepare.ts";

export interface CachedModule<T extends object> {
  readonly load: () => Promise<T>;
  readonly get: () => T | undefined;
}

export function cachedModule<T extends object>(loader: () => Promise<T>): CachedModule<T> {
  let value: T | undefined;
  let pending: Promise<T> | undefined;
  return {
    get: () => value,
    load: () =>
      (pending ??= loader().then(
        (mod) => {
          value = mod;
          return mod;
        },
        (cause: unknown) => {
          pending = undefined;
          throw cause;
        },
      )),
  };
}

const filtersModule = { get: getLoadedFiltersTab, load: loadFiltersTab };
const guideModule = cachedModule(loadGuide);
const itemsModule = cachedModule(loadItemPanels);
const bestiaryModule = cachedModule(loadBestiary);
const gwentModule = cachedModule(loadGwent);
const journalModule = cachedModule(loadJournal);

export function useOptionalModule<T extends object>(requested: boolean, source: CachedModule<T>) {
  const [panel, setPanel] = useState<T | undefined>(source.get);
  const [error, setError] = useState<unknown>();
  const pending = requested && panel === undefined;
  useEffect(() => {
    if (!pending) return;
    let active = true;
    void source.load().then(
      (mod) => {
        if (active) setPanel(mod);
      },
      (cause: unknown) => {
        if (active) setError(cause);
      },
    );
    return () => {
      active = false;
    };
  }, [pending, source]);
  if (error !== undefined) throw error;
  return { panel, pending };
}

// Keep the readable panel while the requested one acquires its module and first rows.
export function usePanelSwap(request: LeftTab, open: boolean, waiting: boolean) {
  const [current, setCurrent] = useState(request);
  const filters = useOptionalModule(open && request === "filters", filtersModule);
  const guide = useOptionalModule(open && request === "guide", guideModule);
  const items = useOptionalModule(open && request === "items", itemsModule);
  const bestiary = useOptionalModule(open && request === "bestiary", bestiaryModule);
  const gwent = useOptionalModule(open && request === "gwent", gwentModule);
  const journal = useOptionalModule(open && request === "quests", journalModule);
  const pending =
    filters.pending ||
    guide.pending ||
    items.pending ||
    bestiary.pending ||
    gwent.pending ||
    journal.pending ||
    waiting;
  if (current !== request && (!open || !pending)) setCurrent(request);
  // React.lazy can still suspend for a paint on an already imported module.
  return {
    current,
    pending: open && pending,
    FiltersTab: filters.panel?.FiltersTab,
    SeoArticle: guide.panel?.SeoArticle,
    ItemBrowser: items.panel?.ItemBrowser,
    BestiaryBrowser: bestiary.panel?.BestiaryBrowser,
    GwentChecklist: gwent.panel?.GwentChecklist,
    QuestPanel: journal.panel?.QuestPanel,
  };
}
