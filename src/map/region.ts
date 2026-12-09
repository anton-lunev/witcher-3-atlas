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

export function worldToPixel(
  layer: AvailableLayer,
  point: WorldPoint,
): { readonly x: LayerPixels; readonly y: LayerPixels } {
  return decodePixel(layerPixel(layer, point));
}

export function pixelToWorld(
  layer: AvailableLayer,
  pixel: { readonly x: LayerPixels; readonly y: LayerPixels },
): WorldPoint {
  return decodeWorld(worldAtPixel(layer, pixel));
}

// No extent: `tileUrl` decides which tiles exist.
export function tileGridFor(layer: AvailableLayer): TileGrid {
  return new TileGrid({
    origin: [layer.origin.x, layer.origin.y],
    resolutions: [...layer.resolutions],
    tileSize: layer.tileSize,
  });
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

export function stepLayer(
  manifest: RegionManifest,
  from: LayerKind | undefined,
  by: number,
): LayerKind | undefined {
  const kinds = availableLayers(manifest).map((layer) => layer.kind);
  const at = from === undefined ? 0 : kinds.indexOf(from);
  return kinds[(at + by + kinds.length) % kinds.length];
}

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
