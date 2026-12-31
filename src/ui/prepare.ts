import { RegistryContext } from "@effect/atom-react";
import type { AtomRegistry } from "effect/reactivity";
import { use } from "react";
import {
  activeLocaleAtom,
  bestiaryAtom,
  bestiaryStringsAtom,
  featuredContainersAtom,
  featuresAtom,
  interiorsAtom,
  legendAtom,
  lootAtom,
  merchantsAtom,
  pinSymbolsAtom,
  questsAtom,
  regionAtom,
  searchAtom,
  stringsAtom,
} from "../data/atlas-data.ts";
import { onIntent } from "../data/prefetch.ts";
import { prepareRegionDecoders } from "../data/manifest.ts";
import type { RegionId } from "../data/schema.ts";
import type { EntityType } from "../seo/site.ts";
import { loadPanelSheet } from "./panel-sheet-loader.ts";

export const loadItemPanels = () => import("../items/lazy-panels.ts");
export const loadEntry = () => import("../monsters/full/MonsterEntry.tsx");
export const loadItemDialog = () => import("../items/ItemDialog.tsx");

export function loadMap() {
  return Promise.all([
    import("../routes/Region.tsx").then(async (mod) => {
      if (typeof matchMedia === "function" && matchMedia("(min-width: 90rem)").matches) {
        await mod.preloadOpenPanels();
      }
      return mod;
    }),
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

export function prepareRegion(
  registry: Registry,
  id: RegionId,
  page: "region" | EntityType | "intent" = "intent",
): void {
  warm(import("../routes/RegionRoute.tsx"));
  warm(prepareRegionDecoders());
  warm(loadMap());
  registry.get(regionAtom(id));
  // Limit speculative reads to the manifest. A direct visit also needs the map's initial layers.
  if (page === "intent") return;
  registry.get(stringsAtom(registry.get(activeLocaleAtom)));
  registry.get(featuresAtom(id));
  registry.get(legendAtom);
  registry.get(pinSymbolsAtom);
  registry.get(interiorsAtom(id));
  registry.get(questsAtom(id));
  registry.get(featuredContainersAtom(id));
  registry.get(merchantsAtom(id));
  if (page === "region") return;
  registry.get(lootAtom);
  if (page === "bestiary") {
    warm(loadEntry());
    registry.get(bestiaryAtom);
    registry.get(bestiaryStringsAtom(registry.get(activeLocaleAtom)));
  } else {
    warm(loadItemDialog());
    registry.get(searchAtom);
  }
}

export function useRegionIntent() {
  const registry = use(RegistryContext);
  return (id: RegionId) => onIntent(() => prepareRegion(registry, id));
}

export function prepareItem(registry: Registry): void {
  registry.get(searchAtom);
  warm(loadItemPanels());
  registry.get(lootAtom);
}

export function prepareMonster(registry: Registry): void {
  registry.get(bestiaryAtom);
  registry.get(bestiaryStringsAtom(registry.get(activeLocaleAtom)));
}

export const entryIntent = onIntent(() => warm(loadEntry()));
