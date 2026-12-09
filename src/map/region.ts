import { Schema } from "effect";
import { Projection } from "ol/proj";
import TileGrid from "ol/tilegrid/TileGrid";
import {
  LayerPixels,
  TileLayer,
  WorldPoint,
  type LayerKind,
  type RegionManifest,
} from "../data/schema.ts";

export type AvailableLayer = Extract<TileLayer, { readonly _tag: "Available" }>;

const isAvailable = TileLayer.isAnyOf(["Available"]);

/**
 * The first and the last of the layer's resolutions in metres per pixel. The
 * schema allows an empty list; the extractor never publishes one, so it is a
 * defect here.
 */
function resolutionRange(layer: AvailableLayer): {
  readonly coarsest: number;
  readonly finest: number;
} {
  const coarsest = layer.resolutions[0];
  const finest = layer.resolutions.at(-1);
  if (coarsest === undefined || finest === undefined) {
    throw new Error(`The ${layer.kind} layer has no resolution`);
  }
  return { coarsest, finest };
}

/** The pixel of the layer's finest level at `point`, measured from the origin, `x` east and `y` south. */
export function worldToPixel(
  layer: AvailableLayer,
  point: WorldPoint,
): { readonly x: LayerPixels; readonly y: LayerPixels } {
  const { finest } = resolutionRange(layer);
  return {
    x: Schema.decodeSync(LayerPixels)((point.x - layer.origin.x) / finest),
    y: Schema.decodeSync(LayerPixels)((layer.origin.y - point.y) / finest),
  };
}

/** The world point at a pixel of the layer's finest level: the inverse of {@link worldToPixel}. */
export function pixelToWorld(
  layer: AvailableLayer,
  pixel: { readonly x: LayerPixels; readonly y: LayerPixels },
): WorldPoint {
  const { finest } = resolutionRange(layer);
  return Schema.decodeSync(WorldPoint)({
    x: layer.origin.x + pixel.x * finest,
    y: layer.origin.y - pixel.y * finest,
  });
}

/** The layer's grid. It has no extent: {@link tileUrl} decides which tiles exist. */
export function tileGridFor(layer: AvailableLayer): TileGrid {
  return new TileGrid({
    origin: [layer.origin.x, layer.origin.y],
    resolutions: [...layer.resolutions],
    tileSize: layer.tileSize,
  });
}

/** A projection in world metres, X east and Y north, whose extent is the region's bounds. */
export function projectionFor(manifest: RegionManifest): Projection {
  const { minX, minY, maxX, maxY } = manifest.bounds;
  return new Projection({
    code: `atlas:${manifest.id}`,
    units: "m",
    extent: [minX, minY, maxX, maxY],
  });
}

/**
 * The URL of the tile at `z`, `x`, `y`; `undefined` when the manifest lists no
 * level `z`, when the cell is outside that level's range, or when it is absent.
 */
export function tileUrl(
  layer: AvailableLayer,
  baseUrl: string,
  z: number,
  x: number,
  y: number,
): string | undefined {
  const level = layer.levels.find((candidate) => candidate.z === z);
  if (
    level === undefined ||
    x < level.minX ||
    x > level.maxX ||
    y < level.minY ||
    y > level.maxY ||
    level.absent.some((tile) => tile.x === x && tile.y === y)
  ) {
    return undefined;
  }
  const path = layer.urlTemplate
    .replace("{z}", `${z}`)
    .replace("{x}", `${x}`)
    .replace("{y}", `${y}`);
  return `${baseUrl}${path}`;
}

export function availableLayers(manifest: RegionManifest): ReadonlyArray<AvailableLayer> {
  return manifest.layers.filter(isAvailable);
}

/**
 * The layer to show: the requested one when it is available, otherwise the
 * regional one, otherwise the first available one; `undefined` when none is.
 */
export function effectiveLayer(
  manifest: RegionManifest,
  requested: LayerKind | undefined,
): LayerKind | undefined {
  const kinds = availableLayers(manifest).map((layer) => layer.kind);
  if (requested !== undefined && kinds.includes(requested)) {
    return requested;
  }
  return kinds.includes("regional") ? "regional" : kinds[0];
}

/** How far the view zooms out (`maxResolution`) and in (`minResolution`), in metres per pixel. */
export function viewLimits(manifest: RegionManifest): {
  readonly minResolution: number;
  readonly maxResolution: number;
} {
  const ranges = availableLayers(manifest).map(resolutionRange);
  if (ranges.length === 0) {
    const { minX, minY, maxX, maxY } = manifest.bounds;
    const maxResolution = Math.max(maxX - minX, maxY - minY) / 512;
    return { minResolution: maxResolution / 64, maxResolution };
  }
  // The finest artwork can be enlarged twice.
  return {
    minResolution: Math.min(...ranges.map((range) => range.finest)) / 2,
    maxResolution: Math.max(...ranges.map((range) => range.coarsest)),
  };
}
