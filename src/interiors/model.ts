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

export type MappedFloor = InteriorFloor & { readonly image: FloorImage };

export interface PlanePoint {
  readonly x: number;
  readonly y: number;
}

export interface FloorPixel {
  readonly u: number;
  readonly v: number;
}

const RADIANS_PER_DEGREE = Math.PI / 180;

const compareStrings = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

export function isMapped(floor: InteriorFloor): floor is MappedFloor {
  return floor.image !== undefined;
}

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

// The extractor uses the same world-to-picture transform (docs/data-sources.md, Interiors).
export function worldToFloor(floor: MappedFloor, point: PlanePoint): FloorPixel {
  const { centre, metresPerPixel, image } = floor;
  const yaw = floor.yaw * RADIANS_PER_DEGREE;
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  const a = dx * Math.cos(yaw) + dy * Math.sin(yaw);
  const b = -dx * Math.sin(yaw) + dy * Math.cos(yaw);
  return { u: image.width / 2 + a / metresPerPixel, v: image.height / 2 - b / metresPerPixel };
}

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

// Prefer the narrowest height range where floor volumes overlap.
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

const compareLinks = (a: InteriorEntrance, b: InteriorEntrance): number =>
  Number(a.link !== "inside") - Number(b.link !== "inside") ||
  a.distance - b.distance ||
  compareStrings(a.floorId, b.floorId);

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
