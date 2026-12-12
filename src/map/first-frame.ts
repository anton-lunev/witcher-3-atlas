import type OlMap from "ol/Map";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { canPrefetch } from "../data/prefetch.ts";
import { firstTile } from "./first-tile.ts";
import { createOverviewLayer } from "./layers.ts";
import { baseMap, tileGridFor, tileUrl } from "./region.ts";

export function adjacentTiles(
  region: LoadedRegion,
  center: number[],
  resolution: number,
): string[] {
  const layers = baseMap(region.manifest);
  if (layers === undefined) return [];
  const layer =
    layers.detail !== undefined && resolution < layers.detail.below
      ? layers.detail.layer
      : layers.base;
  const grid = tileGridFor(layer);
  const z = grid.getZForResolution(resolution);
  return [z - 1, z + 1].flatMap((next) => {
    if (next < 0 || next > grid.getMaxZoom()) return [];
    const [, x, y] = grid.getTileCoordForCoordAndZ(center, next);
    if (x === undefined || y === undefined) return [];
    const url = tileUrl(layer, region.baseUrl, next, x, y);
    return url === undefined ? [] : [url];
  });
}

export function showOverview(map: OlMap, region: LoadedRegion) {
  const view = map.getView();
  const base = baseMap(region.manifest)?.base;
  const resolution = view.getResolution();
  const zoom =
    base && resolution !== undefined ? tileGridFor(base).getZForResolution(resolution) : 0;
  const level = base?.levels.find((each) => each.z === zoom);
  // A second copy of level zero doubles its opacity. A coarse underlay bleeds through sparse levels.
  let overview =
    zoom > 0 && level?.absent.length === 0 && firstTile(region) !== undefined
      ? createOverviewLayer(region, view.getProjection())
      : undefined;
  overview?.setZIndex(-1);
  overview?.setMap(map);
  let idle: number | undefined;
  const remove = () => {
    overview?.setMap(null);
    overview?.dispose();
    overview = undefined;
  };
  map.once("rendercomplete", () => {
    remove();
    if (typeof requestIdleCallback !== "function" || !canPrefetch()) return;
    idle = requestIdleCallback(() => {
      const center = view.getCenter();
      const resolution = view.getResolution();
      if (!canPrefetch() || center === undefined || resolution === undefined) return;
      for (const url of adjacentTiles(region, center, resolution)) {
        if (url === firstTile(region)) continue;
        const image = new Image();
        image.fetchPriority = "low";
        image.src = url;
      }
    });
  });
  return () => {
    if (idle !== undefined) cancelIdleCallback(idle);
    remove();
  };
}
