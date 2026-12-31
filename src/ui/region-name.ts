import { useAtomValue } from "@effect/atom-react";
import {
  activeLocaleAtom,
  entryAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import type { RegionId } from "../data/schema.ts";
import { seedAtom } from "../seo/page-atoms.ts";

// The region's name in the game's words: the prerendered page's own until the strings load.
export function useRegionName(id: RegionId): string | undefined {
  const locale = useAtomValue(activeLocaleAtom);
  const listed = successOf(useDataAtom(entryAtom))?.regions.find((region) => region.id === id);
  const strings = successOf(useDataAtom(stringsAtom(locale)));
  const seed = useAtomValue(seedAtom);
  if (listed !== undefined && strings !== undefined) return regionName(listed, strings);
  if (seed.region === id && seed.page?.head.lang === locale && seed.regionName !== undefined)
    return seed.regionName;
  return listed === undefined ? undefined : regionName(listed, strings);
}
