import { Array as Arr } from "effect";
import { DEVICE_PIXEL_RATIO } from "ol/has.js";
import { Projection } from "ol/proj.js";
import TileGrid from "ol/tilegrid/TileGrid.js";
import { TileLayer, type RegionManifest } from "../data/schema.ts";
import { isListedTile, tilePath } from "./tile-path.ts";

export type AvailableLayer = Extract<TileLayer, { readonly _tag: "Available" }>;

const isAvailable = TileLayer.isAnyOf(["Available"]);

// Past 2 device pixels per CSS pixel finer tiles cost more bytes than the eye gains (docs/performance.md, Tiles).
const MAX_TILE_PIXEL_RATIO = 2;

// OpenLayers uses CSS pixels for the view even when the canvas draws more pixels.
class ScreenTileGrid extends TileGrid {
  readonly #pixelRatio: () => number;

  constructor(options: ConstructorParameters<typeof TileGrid>[0], pixelRatio: () => number) {
    super(options);
    this.#pixelRatio = pixelRatio;
  }

  override getZForResolution(
    resolution: number,
    direction?: Parameters<TileGrid["getZForResolution"]>[1],
  ): number {
    const ratio = Math.min(this.#pixelRatio(), MAX_TILE_PIXEL_RATIO);
    return super.getZForResolution(resolution / ratio, direction);
  }
}

// No extent: `tileUrl` decides which tiles exist.
export function tileGridFor(
  layer: AvailableLayer,
  overview = false,
  pixelRatio = () => DEVICE_PIXEL_RATIO,
): TileGrid {
  return new ScreenTileGrid(
    {
      origin: [layer.origin.x, layer.origin.y],
      resolutions: overview ? [layer.resolutions[0]] : [...layer.resolutions],
      tileSize: layer.tileSize,
    },
    pixelRatio,
  );
}

// Without artwork, each side of the view is at least 512 m, so the coarsest
// resolution stays at least 1 m per pixel and never 0.
const FIT_PIXELS = 512;

// A settings row can have an empty visible rectangle; the view, projection and layers need an area.
export function viewExtent(manifest: RegionManifest): [number, number, number, number] {
  const { minX, minY, maxX, maxY } = manifest.bounds;
  const grow = (min: number, max: number): readonly [number, number] => {
    const extra = Math.max(FIT_PIXELS - (max - min), 0) / 2;
    return [min - extra, max + extra];
  };
  const [west, east] = grow(minX, maxX);
  const [south, north] = grow(minY, maxY);
  return [west, south, east, north];
}

// The game's visible rectangle, which hides the artwork's border. Bounds without
// area have nothing to clip, so the layer takes `viewExtent`.
export function layerExtent(manifest: RegionManifest): [number, number, number, number] {
  const { minX, minY, maxX, maxY } = manifest.bounds;
  return minX < maxX && minY < maxY ? [minX, minY, maxX, maxY] : viewExtent(manifest);
}

// The resolution at which the extent fills the map on both axes, like `background-size: cover`.
export function coverResolution(
  extent: readonly [number, number, number, number],
  size: ReadonlyArray<number>,
): number {
  const [west, south, east, north] = extent;
  const [width = 1, height = 1] = size;
  return Math.min((east - west) / width, (north - south) / height);
}

export function projectionFor(manifest: RegionManifest): Projection {
  return new Projection({ code: `atlas:${manifest.id}`, units: "m", extent: viewExtent(manifest) });
}

export function tileUrl(
  layer: AvailableLayer,
  baseUrl: string,
  z: number,
  x: number,
  y: number,
): string | undefined {
  return isListedTile(layer, z, x, y)
    ? `${baseUrl}${tilePath(layer.urlTemplate, z, x, y)}`
    : undefined;
}

export function availableLayers(manifest: RegionManifest): ReadonlyArray<AvailableLayer> {
  return manifest.layers.filter(isAvailable);
}

// One base map (docs/ui.md section 6.6): the regional art, and over it the outdoor minimap where its
// pixels are finer than the regional art's finest, from that resolution in.
export interface BaseMap {
  readonly base: AvailableLayer;
  readonly detail: { readonly layer: AvailableLayer; readonly below: number } | undefined;
}

export function baseMap(manifest: RegionManifest): BaseMap | undefined {
  const layers = availableLayers(manifest);
  const base = layers.find(({ kind }) => kind === "regional") ?? layers[0];
  if (base === undefined) return undefined;
  const below = Arr.lastNonEmpty(base.resolutions);
  const detail = layers.find(
    (layer) => layer !== base && Arr.lastNonEmpty(layer.resolutions) < below,
  );
  return { base, detail: detail === undefined ? undefined : { layer: detail, below } };
}

// The finest artwork can be enlarged four times: that reaches the floor plans' own pixels in every
// region (docs/ui.md section 9.5).
export const ENLARGEMENT = 4;

const finestArtwork = (layers: ReadonlyArray<AvailableLayer>): number =>
  Math.min(...layers.map((layer) => Arr.lastNonEmpty(layer.resolutions)));

// Cover unless that enlarges the finest artwork past its own pixels; without artwork there is
// nothing to cover (docs/ui.md section 9.5).
export function fitFor(manifest: RegionManifest, size: ReadonlyArray<number>): "cover" | "contain" {
  const layers = availableLayers(manifest);
  if (layers.length === 0) return "contain";
  const cover = coverResolution(viewExtent(manifest), size);
  return cover >= finestArtwork(layers) ? "cover" : "contain";
}

// The coarsest resolution the view may zoom out to: cover where the region covers the map, else
// the coarser of the coarsest artwork and the whole region; without artwork, the longer side
// across FIT_PIXELS (docs/ui.md section 9.5).
export function zoomOutLimit(manifest: RegionManifest, size: ReadonlyArray<number>): number {
  const { maxResolution } = viewLimits(manifest);
  const extent = viewExtent(manifest);
  if (fitFor(manifest, size) === "cover")
    return Math.min(maxResolution, coverResolution(extent, size));
  if (availableLayers(manifest).length === 0) return maxResolution;
  const [west, south, east, north] = extent;
  const [width = 1, height = 1] = size;
  if (width <= 0 || height <= 0) return maxResolution;
  return Math.max(maxResolution, (east - west) / width, (north - south) / height);
}

// The view's zoom levels, coarsest first: twice apart up from the finest view, the first at the
// limit, and the first step at least √2, so a wheel notch from the default view zooms in earnest
// (docs/ui.md section 9.5).
export function zoomLevels(minResolution: number, limit: number): Array<number> {
  const levels: Array<number> = [];
  for (let level = minResolution; level < limit / ZOOM_ROUNDING; level *= 2) levels.unshift(level);
  const [next] = levels;
  if (levels.length > 1 && next !== undefined && limit / next < Math.SQRT2) levels.shift();
  return [Math.max(limit, minResolution), ...(levels.length === 0 ? [minResolution] : levels)];
}

// The 3D view comes close enough for one house, and backs off until the whole region is in it.
const SCENE_FINEST = 0.03;
const SCENE_MARGIN = 1.25;

export function sceneZoomLevels(
  manifest: RegionManifest,
  size: ReadonlyArray<number>,
): Array<number> {
  const [west, south, east, north] = viewExtent(manifest);
  const [width = 1, height = 1] = size;
  let finest = viewLimits(manifest).minResolution;
  while (finest > SCENE_FINEST) finest /= 2;
  const whole = Math.max((east - west) / Math.max(1, width), (north - south) / Math.max(1, height));
  return zoomLevels(finest, Math.max(zoomOutLimit(manifest, size), whole * SCENE_MARGIN));
}

// A level within a rounding error of the limit is the limit.
const ZOOM_ROUNDING = 1 + 1e-9;

export function viewLimits(manifest: RegionManifest): {
  readonly minResolution: number;
  readonly maxResolution: number;
} {
  const layers = availableLayers(manifest);
  if (layers.length === 0) {
    const [minX, minY, maxX, maxY] = viewExtent(manifest);
    const maxResolution = Math.max(maxX - minX, maxY - minY) / FIT_PIXELS;
    return { minResolution: maxResolution / 64, maxResolution };
  }
  return {
    minResolution: finestArtwork(layers) / ENLARGEMENT,
    maxResolution: Math.max(...layers.map((layer) => Arr.headNonEmpty(layer.resolutions))),
  };
}
