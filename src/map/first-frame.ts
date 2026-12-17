import type OlMap from "ol/Map";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { canPrefetch } from "../data/prefetch.ts";
import { firstTile } from "./first-tile.ts";
import { baseMap, tileGridFor, tileUrl } from "./region.ts";
import { hasTileRequest } from "./tile-bytes.ts";

export function adjacentTiles(
  region: LoadedRegion,
  center: number[],
  resolution: number,
  pixelRatio?: () => number,
): string[] {
  const layers = baseMap(region.manifest);
  if (layers === undefined) return [];
  const layer =
    layers.detail !== undefined && resolution < layers.detail.below
      ? layers.detail.layer
      : layers.base;
  const grid = tileGridFor(layer, false, pixelRatio);
  const z = grid.getZForResolution(resolution);
  return [z - 1, z + 1].flatMap((next) => {
    if (next < 0 || next > grid.getMaxZoom()) return [];
    const [, x, y] = grid.getTileCoordForCoordAndZ(center, next);
    if (x === undefined || y === undefined) return [];
    const url = tileUrl(layer, region.baseUrl, next, x, y);
    return url === undefined ? [] : [url];
  });
}

// No low-resolution stand-in under the first frame (owner, 2026-12-11: the blurry image blinking
// before the map looked broken). Once the first frame is complete, the next zoom levels warm up.
export function warmNextTiles(map: OlMap, region: LoadedRegion) {
  const view = map.getView();
  let idle: number | undefined;
  map.once("rendercomplete", () => {
    if (typeof requestIdleCallback !== "function" || !canPrefetch()) return;
    idle = requestIdleCallback(() => {
      const center = view.getCenter();
      const resolution = view.getResolution();
      if (!canPrefetch() || center === undefined || resolution === undefined) return;
      for (const url of adjacentTiles(region, center, resolution, () => map.getPixelRatio())) {
        if (url === firstTile(region) || hasTileRequest(url)) continue;
        const image = new Image();
        image.fetchPriority = "low";
        image.src = url;
      }
    });
  });
  return () => {
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}
