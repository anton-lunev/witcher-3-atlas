import { RegistryContext } from "@effect/atom-react";
import type { AtomRegistry } from "effect/reactivity";
import { use } from "react";
import {
  activeLocaleAtom,
  bestiaryAtom,
  bestiaryStringsAtom,
  catalogStringsAtom,
  itemCatalogAtom,
  lootAtom,
  pinSymbolsAtom,
  regionAtom,
  searchAtom,
} from "../data/atlas-data.ts";
import { onIntent } from "../data/prefetch.ts";
import type { RegionId } from "../data/schema.ts";
import { gwentAtom } from "../gwent/gwent-data.ts";
import type { LeftTab } from "../state/preferences.ts";
import { loadPanelSheet } from "./panel-sheet-loader.ts";

export const loadItemPanels = () => import("../items/lazy-panels.ts");
export const loadBestiary = () => import("../monsters/BestiaryBrowser.tsx");
export const loadEntry = () => import("../monsters/full/MonsterEntry.tsx");
export const loadItemDialog = () => import("../items/ItemDialog.tsx");

export function loadMap() {
  return Promise.all([
    import("../routes/Region.tsx"),
    typeof matchMedia === "function" && matchMedia("(width < 64rem)").matches
      ? loadPanelSheet()
      : undefined,
  ]);
}

type Registry = AtomRegistry.AtomRegistry;

// A speculative import can fail offline. The actual lazy reader owns the error.
export function warm(chunk: Promise<unknown>): void {
  void chunk.catch(() => undefined);
}

export function prepareRegion(registry: Registry, id: RegionId): void {
  warm(import("../routes/RegionRoute.tsx"));
  warm(loadMap());
  registry.get(regionAtom(id));
}

export function useRegionIntent() {
  const registry = use(RegistryContext);
  return (id: RegionId) => onIntent(() => prepareRegion(registry, id));
}

export function prepareItem(registry: Registry): void {
  warm(loadItemPanels());
  registry.get(searchAtom);
  registry.get(lootAtom);
}

export function prepareMonster(registry: Registry): void {
  registry.get(bestiaryAtom);
  registry.get(bestiaryStringsAtom(registry.get(activeLocaleAtom)));
}

export function useTabIntent() {
  const registry = use(RegistryContext);
  return (id: LeftTab) =>
    onIntent(() => {
      if (id === "gwent") registry.get(gwentAtom);
      else if (id === "items") {
        prepareItem(registry);
        registry.get(itemCatalogAtom);
        registry.get(catalogStringsAtom(registry.get(activeLocaleAtom)));
      } else if (id === "bestiary") {
        warm(loadBestiary());
        registry.get(pinSymbolsAtom);
        registry.get(bestiaryAtom);
        registry.get(lootAtom);
      }
    });
}

export const entryIntent = onIntent(() => warm(loadEntry()));
