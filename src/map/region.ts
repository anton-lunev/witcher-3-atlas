import { Array as Arr, Schema } from "effect";
import { Projection } from "ol/proj";
import TileGrid from "ol/tilegrid/TileGrid";
import {
  ControlPoint,
  TileLayer,
  WorldPoint,
  type LayerKind,
  type LayerPixels,
  type RegionManifest,
} from "../data/schema.ts";
import { layerPixel, worldAtPixel } from "./layer-pixel.ts";
import { isListedTile, tilePath } from "./tile-path.ts";

export type AvailableLayer = Extract<TileLayer, { readonly _tag: "Available" }>;

const isAvailable = TileLayer.isAnyOf(["Available"]);

const decodePixel = Schema.decodeSync(ControlPoint.fields.pixel);
const decodeWorld = Schema.decodeSync(WorldPoint);

/** The pixel of the layer's finest level at `point`, measured from the origin, `x` east and `y` south. */
export function worldToPixel(
  layer: AvailableLayer,
  point: WorldPoint,
): { readonly x: LayerPixels; readonly y: LayerPixels } {
  return decodePixel(layerPixel(layer, point));
}

/** The world point at a pixel of the layer's finest level: the inverse of {@link worldToPixel}. */
export function pixelToWorld(
  layer: AvailableLayer,
  pixel: { readonly x: LayerPixels; readonly y: LayerPixels },
): WorldPoint {
  return decodeWorld(worldAtPixel(layer, pixel));
}

/** The layer's grid. It has no extent: {@link tileUrl} decides which tiles exist. */
export function tileGridFor(layer: AvailableLayer): TileGrid {
  return new TileGrid({
    origin: [layer.origin.x, layer.origin.y],
    resolutions: [...layer.resolutions],
    tileSize: layer.tileSize,
  });
}

// Without artwork the view fits the region into this many pixels at its
// coarsest. Each side of the view's extent is at least as many metres, so that
// coarsest resolution is at least 1 m per pixel and never 0.
const FIT_PIXELS = 512;

/**
 * The part of the world the view may show, `[minX, minY, maxX, maxY]`: the
 * region's bounds, each side grown around its centre to at least 512 m. The
 * bounds may have zero width or height (a settings row with an empty visible
 * rectangle); the view, its fit, the projection and the layers need an area.
 */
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

/**
 * Where a base layer is drawn, `[minX, minY, maxX, maxY]`: the region's
 * bounds, the game's visible rectangle, which also hides the artwork's border.
 * Bounds without area have nothing to clip to, so the layer takes
 * {@link viewExtent}.
 */
export function layerExtent(manifest: RegionManifest): [number, number, number, number] {
  const { minX, minY, maxX, maxY } = manifest.bounds;
  return minX < maxX && minY < maxY ? [minX, minY, maxX, maxY] : viewExtent(manifest);
}

/** A projection in world metres, X east and Y north, whose extent is {@link viewExtent}. */
export function projectionFor(manifest: RegionManifest): Projection {
  return new Projection({ code: `atlas:${manifest.id}`, units: "m", extent: viewExtent(manifest) });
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
  return isListedTile(layer, z, x, y)
    ? `${baseUrl}${tilePath(layer.urlTemplate, z, x, y)}`
    : undefined;
}

export function availableLayers(manifest: RegionManifest): ReadonlyArray<AvailableLayer> {
  return manifest.layers.filter(isAvailable);
}

/** Step through the available layers in manifest order, starting at the first if unset. */
export function stepLayer(
  manifest: RegionManifest,
  from: LayerKind | undefined,
  by: number,
): LayerKind | undefined {
  const kinds = availableLayers(manifest).map((layer) => layer.kind);
  const at = from === undefined ? 0 : kinds.indexOf(from);
  return kinds[(at + by + kinds.length) % kinds.length];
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
  const layers = availableLayers(manifest);
  if (layers.length === 0) {
    const [minX, minY, maxX, maxY] = viewExtent(manifest);
    const maxResolution = Math.max(maxX - minX, maxY - minY) / FIT_PIXELS;
    return { minResolution: maxResolution / 64, maxResolution };
  }
  // The finest artwork can be enlarged twice.
  return {
    minResolution: Math.min(...layers.map((layer) => Arr.lastNonEmpty(layer.resolutions))) / 2,
    maxResolution: Math.max(...layers.map((layer) => Arr.headNonEmpty(layer.resolutions))),
  };
}
