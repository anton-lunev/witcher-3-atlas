import { memoize } from "effect/Function";
import type { FloorId, InteriorFloor, InteriorIndex } from "../data/schema.ts";
import { plansOf } from "./plans.ts";
import { geometryFloor } from "./scene-geometry.ts";
import { verifiedFloors } from "./scene-geometry-ids.ts";

export const sceneRooms = memoize((index: InteriorIndex) =>
  withRoomGeometry(index, verifiedFloors),
);

export function withRoomGeometry(
  index: InteriorIndex,
  verified: ReadonlySet<string>,
): InteriorIndex {
  const replacements = new Map<FloorId, InteriorFloor>();
  for (const plan of plansOf(index)) {
    if (plan.interiors.length !== 1 || plan.images.some(Boolean)) continue;
    const room = plan.interiors[0]!;
    if (room.evidence.footprint !== "stored") continue;
    const additions = new Map<FloorId, InteriorFloor>();
    for (const floor of room.floors) {
      if (!verified.has(floor.id)) continue;
      const mapped = geometryFloor(floor);
      if (mapped) additions.set(floor.id, mapped);
    }
    if (!additions.size) continue;
    // The original stops already interleave storeys without pictures. Keep that order,
    // including groups of picture tiles and gaps for storeys that lack a verified mesh.
    let level = 0;
    for (const stop of plan.stops) {
      const added = additions.get(stop.floor);
      if (added) replacements.set(stop.floor, { ...added, level: level++ });
      else if (stop.level !== undefined) {
        for (const floor of plan.levels[stop.level]!)
          replacements.set(floor.id, { ...floor, level });
        level++;
      }
    }
  }
  if (!replacements.size) return index;
  const interiors = index.interiors.map((room) =>
    room.floors.some((floor) => replacements.has(floor.id))
      ? { ...room, floors: room.floors.map((floor) => replacements.get(floor.id) ?? floor) }
      : room,
  );
  return { ...index, interiors };
}
