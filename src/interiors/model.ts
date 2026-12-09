import type {
  FeatureId,
  FloorId,
  FloorImage,
  Interior,
  InteriorEntrance,
  InteriorFloor,
  InteriorIndex,
} from "../data/schema.ts";

// Without the browser, React or OpenLayers: the extractor loads this module in Node.

/** A floor with a picture. */
export type MappedFloor = InteriorFloor & { readonly image: FloorImage };

/** A point of the ground plane in world metres. */
export interface PlanePoint {
  readonly x: number;
  readonly y: number;
}

/** A pixel of a floor picture: `u` to the right and `v` down, from the picture's top-left corner. */
export interface FloorPixel {
  readonly u: number;
  readonly v: number;
}

const RADIANS_PER_DEGREE = Math.PI / 180;

/** Strings by code unit. */
const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function isMapped(floor: InteriorFloor): floor is MappedFloor {
  return floor.image !== undefined;
}

/** Whether `point` lies inside the closed outline `polygon`, by ray casting. */
export function pointInPolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): boolean {
  let inside = false;
  polygon.forEach((corner, index) => {
    const previous = polygon.at(index - 1) ?? corner;
    if (
      corner.y > point.y !== previous.y > point.y &&
      point.x <
        ((previous.x - corner.x) * (point.y - corner.y)) / (previous.y - corner.y) + corner.x
    ) {
      inside = !inside;
    }
  });
  return inside;
}

/** The distance from `point` to the segment from `a` to `b`. */
function distanceToSegment(a: PlanePoint, b: PlanePoint, point: PlanePoint): number {
  const ex = b.x - a.x;
  const ey = b.y - a.y;
  const length = ex * ex + ey * ey;
  const along =
    length === 0
      ? 0
      : Math.min(1, Math.max(0, ((point.x - a.x) * ex + (point.y - a.y) * ey) / length));
  return Math.hypot(point.x - (a.x + along * ex), point.y - (a.y + along * ey));
}

/** 0 inside the closed outline `polygon`; otherwise the distance to its nearest edge. */
export function distanceToPolygon(polygon: ReadonlyArray<PlanePoint>, point: PlanePoint): number {
  if (pointInPolygon(polygon, point)) {
    return 0;
  }
  return Math.min(
    ...polygon.map((corner, index) =>
      distanceToSegment(polygon.at(index - 1) ?? corner, corner, point),
    ),
  );
}

/** The picture pixel at a world point: the rule of `docs/data-sources.md`, section Interiors, part From world position to picture pixel. */
export function worldToFloor(floor: MappedFloor, point: PlanePoint): FloorPixel {
  const { centre, metresPerPixel, image } = floor;
  const yaw = floor.yaw * RADIANS_PER_DEGREE;
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  const a = dx * Math.cos(yaw) + dy * Math.sin(yaw);
  const b = -dx * Math.sin(yaw) + dy * Math.cos(yaw);
  return { u: image.width / 2 + a / metresPerPixel, v: image.height / 2 - b / metresPerPixel };
}

/** The world point at a picture pixel: the inverse of {@link worldToFloor}. */
export function floorToWorld(floor: MappedFloor, pixel: FloorPixel): PlanePoint {
  const { centre, metresPerPixel, image } = floor;
  const yaw = floor.yaw * RADIANS_PER_DEGREE;
  const a = (pixel.u - image.width / 2) * metresPerPixel;
  const b = -(pixel.v - image.height / 2) * metresPerPixel;
  return {
    x: centre.x + a * Math.cos(yaw) - b * Math.sin(yaw),
    y: centre.y + a * Math.sin(yaw) + b * Math.cos(yaw),
  };
}

/**
 * The floor whose footprint contains the point and whose `minZ` to `maxZ`,
 * both ends included, contains `z`. Where volumes overlap, the atlas's own
 * choice: the floor with the smallest height range, then the smallest ID.
 */
export function locateFloor(
  index: InteriorIndex,
  position: { readonly x: number; readonly y: number; readonly z: number },
): InteriorFloor | undefined {
  const range = (floor: InteriorFloor): number => floor.maxZ - floor.minZ;
  return index.interiors
    .flatMap((interior) => interior.floors)
    .filter(
      (floor) =>
        floor.minZ <= position.z &&
        position.z <= floor.maxZ &&
        pointInPolygon(floor.footprint, position),
    )
    .toSorted((a, b) => range(a) - range(b) || compareStrings(a.id, b.id))
    .at(0);
}

/** The floor with the ID `floor`, its interior, and its number: 1 for the first floor of the interior, in stored order. */
export function findFloor(
  index: InteriorIndex,
  floor: FloorId,
):
  | { readonly interior: Interior; readonly floor: InteriorFloor; readonly number: number }
  | undefined {
  for (const interior of index.interiors) {
    const at = interior.floors.findIndex((candidate) => candidate.id === floor);
    const found = interior.floors[at];
    if (found !== undefined) {
      return { interior, floor: found, number: at + 1 };
    }
  }
  return undefined;
}

/** An `inside` link before a `nearest` one, then the smaller distance, then the smaller floor ID. */
const compareLinks = (a: InteriorEntrance, b: InteriorEntrance): number =>
  Number(a.link !== "inside") - Number(b.link !== "inside") ||
  a.distance - b.distance ||
  compareStrings(a.floorId, b.floorId);

/** One floor for each linked entrance pin, the best of its links by {@link compareLinks}; sorted by feature ID. */
export function entranceFloors(index: InteriorIndex): ReadonlyMap<FeatureId, FloorId> {
  const best = new Map<FeatureId, InteriorEntrance>();
  for (const entrance of index.interiors.flatMap((interior) => interior.entrances)) {
    const current = best.get(entrance.featureId);
    if (current === undefined || compareLinks(entrance, current) < 0) {
      best.set(entrance.featureId, entrance);
    }
  }
  return new Map(
    [...best.values()]
      .toSorted((a, b) => compareStrings(a.featureId, b.featureId))
      .map((entrance) => [entrance.featureId, entrance.floorId]),
  );
}
