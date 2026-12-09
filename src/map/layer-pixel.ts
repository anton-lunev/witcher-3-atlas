import { Array as Arr } from "effect";

// Without OpenLayers: the extractor loads this module in Node, where `ol` does not resolve.

/**
 * A published layer's grid: its origin, the north-west corner of the world
 * square in world metres, and its resolutions in metres per pixel, coarsest first.
 */
export interface LayerGrid {
  readonly origin: { readonly x: number; readonly y: number };
  readonly resolutions: Arr.NonEmptyReadonlyArray<number>;
}

/** The pixel of the layer's finest level at the world point `world`, measured from the origin, `x` east and `y` south. */
export function layerPixel(
  grid: LayerGrid,
  world: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  const finest = Arr.lastNonEmpty(grid.resolutions);
  return { x: (world.x - grid.origin.x) / finest, y: (grid.origin.y - world.y) / finest };
}

/** The world point at a pixel of the layer's finest level: the inverse of {@link layerPixel}. */
export function worldAtPixel(
  grid: LayerGrid,
  pixel: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  const finest = Arr.lastNonEmpty(grid.resolutions);
  return { x: grid.origin.x + pixel.x * finest, y: grid.origin.y - pixel.y * finest };
}
