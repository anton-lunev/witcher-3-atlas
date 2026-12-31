import { Schema } from "effect";
import { WorldPoint, type FloorImage, type InteriorFloor } from "../data/schema.ts";
import type { MappedFloor } from "./model.ts";

// The renderer rasterizes the trigger footprint for clipping only. No picture is fetched.
const GEOMETRY_ONLY = "geometry-only:";
const point = Schema.decodeSync(WorldPoint);

export const hasFloorGeometryOnly = (floor: { readonly image?: FloorImage }): boolean =>
  floor.image?.path === GEOMETRY_ONLY;

export function geometryFloor(floor: InteriorFloor): MappedFloor | undefined {
  if (floor.image || floor.footprint.length < 3) return undefined;
  const xs = floor.footprint.map(({ x }) => x);
  const ys = floor.footprint.map(({ y }) => y);
  const west = Math.min(...xs);
  const south = Math.min(...ys);
  const east = Math.max(...xs);
  const north = Math.max(...ys);
  if (east <= west || north <= south) return undefined;
  return {
    ...floor,
    centre: point({ x: (west + east) / 2, y: (south + north) / 2 }),
    yaw: 0,
    metresPerPixel: 0.01,
    image: {
      path: GEOMETRY_ONLY,
      width: Math.ceil((east - west) * 100),
      height: Math.ceil((north - south) * 100),
    },
  };
}
