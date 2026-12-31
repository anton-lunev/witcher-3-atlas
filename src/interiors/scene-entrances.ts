import { Schema } from "effect";
import { memoize } from "effect/Function";
import { Feature, type InteriorEntrance, type InteriorIndex } from "../data/schema.ts";
import { pointInPolygon } from "./model.ts";
import { mineLinks } from "./scene-mine.ts";
import { sceneMouths } from "./scene-mouths.ts";

const pin = Schema.decodeSync(Feature);

// The layer and the plan caches both key off the identities of these two lists.
const linked = memoize((index: InteriorIndex) =>
  memoize((features: ReadonlyArray<Feature>) => addEntrances(features, index)),
);

export function sceneEntrances(
  features: ReadonlyArray<Feature> | undefined,
  index: InteriorIndex | undefined,
) {
  if (!features || !index) return { features, index };
  return linked(index)(features);
}

function addEntrances(features: ReadonlyArray<Feature>, index: InteriorIndex) {
  const extra: Feature[] = [];
  let interiors = index.interiors;
  for (const mouth of sceneMouths[index.region] ?? []) {
    const id = `${index.region}/Entrance/${mouth.tag}`;
    if (features.some((feature) => feature.id === id)) continue;
    const interior = interiors.find(
      (item) => item.kind === "entity" && item.floors.some((floor) => floor.id === mouth.floorId),
    );
    const floor = interior?.floors.find((item) => item.id === mouth.floorId);
    const { position, source } = mouth;
    if (
      !interior ||
      !floor?.image ||
      !pointInPolygon(floor.footprint, position) ||
      interior.entrances.some((entry) => entry.floorId === floor.id)
    )
      continue;
    // The abandoned village well opens above the cave's trigger volume.
    const distance = Math.max(floor.minZ - position.z, position.z - floor.maxZ, 0);
    if (distance && (floor.name !== "prologue_well_cave_01" || distance > 5)) continue;
    const marker = pin({
      id,
      sourceTag: mouth.tag,
      kind: "pin",
      pinType: "Entrance",
      position,
      expansion: interior.expansion,
      source: { bundle: "buffers.bundle", ...source },
    });
    extra.push(marker);
    const link: InteriorEntrance = {
      featureId: marker.id,
      position: marker.position,
      floorId: floor.id,
      link: distance ? "nearest" : "inside",
      distance,
    };
    interiors = interiors.map((item) =>
      item === interior ? { ...item, entrances: [...item.entrances, link] } : item,
    );
  }
  return mineLinks(
    extra.length ? { ...index, interiors } : index,
    extra.length ? features.concat(extra) : features,
  );
}
