import { memoize } from "effect/Function";
import type { ContainersFile, Feature, FeatureId, FloorId } from "../data/schema.ts";
import type { Plan } from "./plans.ts";

const bySite = memoize((file: ContainersFile) => {
  const loot = new Map<FeatureId, { position: Feature["position"]; floorId: FloorId }>();
  for (const { pins, floor, position } of file.containers) {
    if (!pins || floor === undefined) continue;
    const floorId = file.floors[floor]?.floor;
    if (floorId === undefined) continue;
    for (const id of pins) loot.set(id, { position, floorId });
  }
  return loot;
});

// A site's surface marker can be outside its treasure's room. Open the loot's own floor on
// selection, but only move the marker to the object's coordinates inside that plan.
export function sceneLoot(
  sites: ReadonlyArray<Feature>,
  file: ContainersFile,
  plan: Plan | undefined,
): ReadonlyArray<Feature> {
  const loot = bySite(file);
  if (!loot.size) return sites;
  const floors = new Set(plan?.floors.map(({ id }) => id));
  return sites.map((site) => {
    const at = loot.get(site.id);
    if (!at) return site;
    if (floors.has(at.floorId)) return { ...site, ...at };
    return site.floorId === at.floorId ? site : { ...site, floorId: at.floorId };
  });
}
