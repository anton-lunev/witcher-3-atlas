import type { AtlasEntry, RegionId } from "../data/schema.ts";

export function regionsByWorld(entry: Pick<AtlasEntry, "regions">): ReadonlyMap<string, RegionId> {
  const regions = new Map<string, RegionId>();
  for (const { id, worlds } of entry.regions) {
    for (const world of worlds ?? []) regions.set(world, id);
  }
  return regions;
}

// The decoder already writes "/" for "\"; a save from another tool may not. Nothing else changes.
export const regionOfWorld = (
  regions: ReadonlyMap<string, RegionId>,
  world: string,
): RegionId | undefined => regions.get(world.replaceAll("\\", "/"));
