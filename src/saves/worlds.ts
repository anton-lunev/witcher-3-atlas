import type { AtlasEntry, RegionId } from "../data/schema.ts";

export function regionsByWorld(entry: Pick<AtlasEntry, "regions">): ReadonlyMap<string, RegionId> {
  const regions = new Map<string, RegionId>();
  for (const { id, worlds } of entry.regions) {
    for (const world of worlds ?? []) regions.set(world.toLowerCase(), id);
  }
  return regions;
}

// The decoder already writes "/" for "\"; a save from another tool may not. Depot paths ignore
// case, so both sides are lower case.
export const regionOfWorld = (
  regions: ReadonlyMap<string, RegionId>,
  world: string,
): RegionId | undefined => regions.get(world.replaceAll("\\", "/").toLowerCase());
