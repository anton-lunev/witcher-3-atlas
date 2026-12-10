import type { PlanePoint } from "../../src/interiors/model.ts";
import type { LayerPlan } from "../tiles/calibration.ts";
import type { RoofSampler } from "./picture-fit.ts";

/** The minimap paints roofs red to orange: red well above green and blue. */
export const isRoof = (red: number, green: number, blue: number): boolean =>
  red >= 70 && red >= 1.35 * green && red >= 1.6 * blue;

/** A decoded tile: `size × size` pixels of R, G, B, A. */
export type TileDecoder = (path: string) => {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
};

/**
 * The roofs of the finest level of the minimap `plan`, its origin already on the world: at a world
 * point, the share of roof pixels in the 3 × 3 pixels around it, which lets a fit slide along an
 * edge. Tiles are decoded when first read and kept as masks.
 */
export function minimapRoofs(plan: LayerPlan, decode: TileDecoder): RoofSampler {
  const finest = plan.resolutions.at(-1) ?? 1;
  const z = plan.resolutions.length - 1;
  const paths = new Map(
    plan.tiles.filter((tile) => tile.z === z).map((tile) => [`${tile.x}/${tile.y}`, tile.path]),
  );
  const masks = new Map<string, Uint8Array | undefined>();
  const size = plan.tileSize;
  const maskOf = (x: number, y: number): Uint8Array | undefined => {
    const key = `${x}/${y}`;
    if (masks.has(key)) return masks.get(key);
    const path = paths.get(key);
    let mask: Uint8Array | undefined;
    if (path !== undefined) {
      const { width, height, rgba } = decode(path);
      mask = new Uint8Array(size * size);
      for (let row = 0; row < Math.min(size, height); row += 1) {
        for (let col = 0; col < Math.min(size, width); col += 1) {
          const at = (row * width + col) * 4;
          mask[row * size + col] = isRoof(rgba[at] ?? 0, rgba[at + 1] ?? 0, rgba[at + 2] ?? 0)
            ? 1
            : 0;
        }
      }
    }
    masks.set(key, mask);
    return mask;
  };
  const pixel = (col: number, row: number): number | undefined =>
    maskOf(Math.floor(col / size), Math.floor(row / size))?.[
      (row - Math.floor(row / size) * size) * size + (col - Math.floor(col / size) * size)
    ];
  return (point: PlanePoint) => {
    const col = Math.floor((point.x - plan.origin.x) / finest);
    const row = Math.floor((plan.origin.y - point.y) / finest);
    let sum = 0;
    let count = 0;
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -1; dx <= 1; dx += 1) {
        const value = pixel(col + dx, row + dy);
        if (value === undefined) continue;
        sum += value;
        count += 1;
      }
    }
    return count === 0 ? undefined : sum / count;
  };
}
