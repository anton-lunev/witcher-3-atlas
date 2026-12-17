import { load } from "ol/Image";
import TileLayer from "ol/layer/Tile";
import type OlMap from "ol/Map";
import type { Projection } from "ol/proj";
import ImageTile from "ol/source/ImageTile";
import Tile from "ol/Tile";
import TileState from "ol/TileState";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { baseMap, layerExtent, tileGridFor, tileUrl, type AvailableLayer } from "./region.ts";
import { tileBytes } from "./tile-bytes.ts";
import { isListedTile } from "./tile-path.ts";

const decodeTile = async (url: string, signal: AbortSignal): Promise<HTMLImageElement> => {
  if (signal.aborted) throw signal.reason;
  const image = new Image();
  image.src = url;
  const cancel = () => image.removeAttribute("src");
  signal.addEventListener("abort", cancel);
  try {
    if (typeof image.decode === "function") await image.decode();
    else await load(image);
  } catch (error) {
    if (!image.complete || image.naturalWidth === 0) throw error;
  } finally {
    signal.removeEventListener("abort", cancel);
  }
  if (signal.aborted) throw signal.reason;
  return image;
};

// Chromium can decode an <img> again on first draw. A bitmap from bytes avoids that stall.
export const tileBitmap = async (
  url: string,
  signal: AbortSignal,
): Promise<ImageBitmap | HTMLImageElement> => {
  if (
    typeof createImageBitmap !== "function" ||
    typeof ImageBitmap === "undefined" ||
    typeof ImageBitmap.prototype.close !== "function"
  )
    return decodeTile(url, signal);
  try {
    const bytes = await tileBytes(url, signal);
    if (signal.aborted) throw signal.reason;
    const bitmap = await createImageBitmap(bytes);
    // OpenLayers aborts on eviction, but createImageBitmap cannot be cancelled.
    if (signal.aborted) {
      bitmap.close();
      throw signal.reason;
    }
    signal.addEventListener("abort", () => bitmap.close(), { once: true });
    return bitmap;
  } catch (error) {
    if (signal.aborted) throw error;
    return decodeTile(url, signal);
  }
};

// The layer property that marks a base layer and names its kind.
const KIND = "kind";

// A missing tile is loaded and fully transitioned, so a parent cannot fill the gap during a fade.
// Returning null would show the coarser stand-in tile there. `getTile` is an override, not @api: recheck on an ol upgrade past 10.11.0.
class ListedTiles extends ImageTile {
  readonly #layer: AvailableLayer;
  readonly #alpha: Tile["getAlpha"];

  constructor(
    layer: AvailableLayer,
    baseUrl: string,
    projection: Projection,
    overview = false,
    pixelRatio?: () => number,
  ) {
    super({
      projection,
      tileGrid: tileGridFor(layer, overview, pixelRatio),
      transition: overview ? 0 : 150,
      wrapX: false,
      loader: (z, x, y, { signal }) => {
        const url = tileUrl(layer, baseUrl, z, x, y);
        return url === undefined
          ? Promise.reject(new Error(`The manifest lists no tile ${z}/${x}/${y}`))
          : tileBitmap(url, signal);
      },
    });
    this.#layer = layer;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    this.#alpha = function (this: Tile, id, time) {
      return reduced.matches ? 1 : Tile.prototype.getAlpha.call(this, id, time);
    };
  }

  override getTile(...args: Parameters<ImageTile["getTile"]>): ReturnType<ImageTile["getTile"]> {
    const tile = super.getTile(...args);
    const [z, x, y] = args;
    if (tile !== null && !isListedTile(this.#layer, z, x, y)) {
      tile.setState(TileState.LOADED);
      tile.getAlpha = () => 1;
    } else if (tile !== null) tile.getAlpha = this.#alpha;
    return tile;
  }
}

export function createOverviewLayer(
  region: LoadedRegion,
  projection: Projection,
): TileLayer<ImageTile> | undefined {
  const base = baseMap(region.manifest)?.base;
  if (base === undefined) return undefined;
  return new TileLayer({
    extent: layerExtent(region.manifest),
    source: new ListedTiles(base, region.baseUrl, projection, true),
  });
}

// The regional art always, and the finer outdoor minimap over it from the crossover in, so the map
// needs no manual choice (docs/ui.md section 6.6). An unlisted outdoor cell lets the art below show.
export function createBaseLayers(
  region: LoadedRegion,
  projection: Projection,
  pixelRatio?: () => number,
): ReadonlyArray<TileLayer<ImageTile>> {
  const extent = layerExtent(region.manifest);
  const map = baseMap(region.manifest);
  if (map === undefined) return [];
  const layerOf = (layer: AvailableLayer, maxResolution?: number) =>
    new TileLayer({
      extent,
      properties: { [KIND]: layer.kind },
      source: new ListedTiles(layer, region.baseUrl, projection, false, pixelRatio),
      ...(maxResolution === undefined ? {} : { maxResolution }),
    });
  return map.detail === undefined
    ? [layerOf(map.base)]
    : [layerOf(map.base), layerOf(map.detail.layer, map.detail.below)];
}

export function disposeMap(map: OlMap): void {
  // Release the backing stores before the next region allocates its canvases on mobile Safari.
  for (const canvas of map.getViewport()?.querySelectorAll("canvas") ?? []) canvas.width = 0;
  map.setTarget(undefined);
  // OpenLayers 10.11 leaves renderer caches alive when the map is disposed.
  for (const layer of map.getAllLayers()) {
    if (
      layer instanceof TileLayer &&
      layer.hasRenderer() &&
      layer.getSource() instanceof ListedTiles
    )
      layer.getRenderer()?.getTileCache().clear();
  }
  map.dispose();
  map.getView().cancelAnimations();
}
