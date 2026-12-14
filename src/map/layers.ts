import { load } from "ol/Image";
import TileLayer from "ol/layer/Tile";
import type OlMap from "ol/Map";
import type { Projection } from "ol/proj";
import ImageTile from "ol/source/ImageTile";
import Tile from "ol/Tile";
import TileState from "ol/TileState";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { baseMap, layerExtent, tileGridFor, tileUrl, type AvailableLayer } from "./region.ts";
import { isListedTile } from "./tile-path.ts";

// Decode off the main thread without creating an ImageBitmap copy, so newly loaded tiles do not stall drawImage.
export const decodeTile = (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  if (typeof image.decode !== "function") return load(image);
  return image.decode().then(
    () => image,
    (error: unknown) => {
      if (image.complete && image.naturalWidth > 0) return image;
      throw error;
    },
  );
};

// The layer property that marks a base layer and names its kind.
const KIND = "kind";

// A missing tile is loaded and fully transitioned, so a parent cannot fill the gap during a fade.
// Returning null would show the coarser stand-in tile there. `getTile` is an override, not @api: recheck on an ol upgrade past 10.11.0.
class ListedTiles extends ImageTile {
  readonly #layer: AvailableLayer;
  readonly #alpha: Tile["getAlpha"];

  constructor(layer: AvailableLayer, baseUrl: string, projection: Projection, overview = false) {
    super({
      projection,
      tileGrid: tileGridFor(layer, overview),
      transition: overview ? 0 : 150,
      wrapX: false,
      // Its own `Image`, without `crossOrigin`: the `url` option would set it to
      // "anonymous", and the tiles are same-origin.
      loader: (z, x, y) => {
        const url = tileUrl(layer, baseUrl, z, x, y);
        return url === undefined
          ? Promise.reject(new Error(`The manifest lists no tile ${z}/${x}/${y}`))
          : decodeTile(url);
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
): ReadonlyArray<TileLayer<ImageTile>> {
  const extent = layerExtent(region.manifest);
  const map = baseMap(region.manifest);
  if (map === undefined) return [];
  const layerOf = (layer: AvailableLayer, maxResolution?: number) =>
    new TileLayer({
      extent,
      properties: { [KIND]: layer.kind },
      source: new ListedTiles(layer, region.baseUrl, projection),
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
  map.dispose();
  map.getView().cancelAnimations();
}
