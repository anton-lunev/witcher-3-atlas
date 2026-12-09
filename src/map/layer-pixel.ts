import { Array as Arr } from "effect";

// Without OpenLayers: the extractor loads this module in Node, where `ol` does not resolve.

export interface LayerGrid {
  readonly origin: { readonly x: number; readonly y: number };
  readonly resolutions: Arr.NonEmptyReadonlyArray<number>;
}

export function layerPixel(
  grid: LayerGrid,
  world: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  const finest = Arr.lastNonEmpty(grid.resolutions);
  return { x: (world.x - grid.origin.x) / finest, y: (grid.origin.y - world.y) / finest };
}

export function worldAtPixel(
  grid: LayerGrid,
  pixel: { readonly x: number; readonly y: number },
): { readonly x: number; readonly y: number } {
  const finest = Arr.lastNonEmpty(grid.resolutions);
  return { x: grid.origin.x + pixel.x * finest, y: grid.origin.y - pixel.y * finest };
}
