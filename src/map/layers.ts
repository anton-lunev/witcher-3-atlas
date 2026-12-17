import { buffer, getIntersection } from "ol/extent";
import { load } from "ol/Image";
import TileLayer from "ol/layer/Tile";
import type { EventsKey } from "ol/events";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import { unByKey } from "ol/Observable";
import type { Projection } from "ol/proj";
import CanvasTileLayerRenderer from "ol/renderer/canvas/TileLayer";
import ImageTile from "ol/source/ImageTile";
import Tile from "ol/Tile";
import TileState from "ol/TileState";
import ViewHint from "ol/ViewHint";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { canPrefetch } from "../data/prefetch.ts";
import { baseMap, layerExtent, tileGridFor, tileUrl, type AvailableLayer } from "./region.ts";
import { tileBytes } from "./tile-bytes.ts";
import { isListedTile, opaqueOver } from "./tile-path.ts";

export const decodeTile = async (url: string, signal?: AbortSignal): Promise<HTMLImageElement> => {
  if (signal?.aborted) throw signal.reason;
  const image = new Image();
  image.src = url;
  const cancel = () => image.removeAttribute("src");
  signal?.addEventListener("abort", cancel);
  try {
    if (typeof image.decode === "function") await image.decode();
    else await load(image);
  } catch (error) {
    if (!image.complete || image.naturalWidth === 0) throw error;
  } finally {
    signal?.removeEventListener("abort", cancel);
  }
  if (signal?.aborted) throw signal.reason;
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

  constructor(layer: AvailableLayer, baseUrl: string, projection: Projection, overview = false) {
    super({
      projection,
      tileGrid: tileGridFor(layer, overview),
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

type Extent = [number, number, number, number];
type HiddenOf = (z: number, x: number, y: number, frameState: FrameState) => boolean;

const viewKey = ({ viewState: { center, resolution } }: FrameState) =>
  `${center.join(",")} ${resolution}`;

const still = ({ viewHints }: FrameState) =>
  viewHints[ViewHint.ANIMATING] === 0 && viewHints[ViewHint.INTERACTING] === 0;

// A hidden tile waits in the error state: OpenLayers neither requests it nor counts it as loading,
// and draws a coarser cached tile there. It loads once the tiles in view have loaded and the view
// rests, so a zoom out finds it there; never skipped for good, as a fast zoom out showed blank map.
class WaitingTilesRenderer<Layer extends RegionalLayer> extends CanvasTileLayerRenderer<Layer> {
  readonly #waiting = new WeakSet<Tile>();

  protected override getTile(z: number, x: number, y: number, frameState: FrameState) {
    const tile = super.getTile(z, x, y, frameState);
    const state = tile?.getState();
    if (tile === null || (state !== TileState.IDLE && state !== TileState.ERROR)) return tile;
    const layer = this.getLayer();
    const load =
      (layer.rested === viewKey(frameState) && still(frameState) && canPrefetch()) ||
      !layer.hidden(z, x, y, frameState);
    if (!load && state === TileState.IDLE) {
      this.#waiting.add(tile);
      tile.setState(TileState.ERROR);
    } else if (load && this.#waiting.delete(tile)) tile.setState(TileState.IDLE);
    return tile;
  }
}

class RegionalLayer extends TileLayer<ImageTile> {
  readonly hidden: HiddenOf;
  // The view of the last frame after which no tile was queued or loading and the view stood still.
  // Read in the frame after: by then every layer has queued its tiles for that view.
  rested: string | undefined;
  #listener: EventsKey | undefined;

  constructor(options: ConstructorParameters<typeof TileLayer<ImageTile>>[0], hidden: HiddenOf) {
    super(options);
    this.hidden = hidden;
  }

  override setMapInternal(map: OlMap | null): void {
    if (this.#listener !== undefined) unByKey(this.#listener);
    super.setMapInternal(map);
    this.#listener = map?.on("postrender", ({ frameState }) => {
      if (frameState === null) return;
      const { tileQueue } = frameState;
      const rested =
        still(frameState) && tileQueue.getTilesLoading() === 0 && tileQueue.getCount() === 0
          ? viewKey(frameState)
          : undefined;
      if (rested === this.rested) return;
      this.rested = rested;
      // One more frame, which queues the waiting tiles.
      if (rested !== undefined) this.changed();
    });
  }

  override createRenderer() {
    return new WaitingTilesRenderer(this, { cacheSize: this.getCacheSize() });
  }
}

// Each layer rounds its tile edges to whole pixels on its own, so the minimap must reach past the
// tile. The two layers share their clip, so not past the region's edge.
const EDGE_PIXELS = 2;

// Hidden where the minimap draws opaque tiles over it, now and at the end of the current zoom.
// Only the manifest's list of opaque tiles counts, never pixels read at runtime.
function hiddenUnder(
  base: AvailableLayer,
  detail: AvailableLayer,
  below: number,
  extent: Extent,
): HiddenOf {
  const baseGrid = tileGridFor(base);
  const detailGrid = tileGridFor(detail);
  return (z, x, y, { viewState }) => {
    const tile = baseGrid.getTileCoordExtent([z, x, y]);
    const hides = (resolution: number) => {
      if (resolution >= below) return false;
      const level = detailGrid.getZForResolution(resolution);
      const margin = EDGE_PIXELS * Math.max(resolution, detailGrid.getResolution(level));
      const [west = 0, south = 0, east = 0, north = 0] = getIntersection(
        buffer(tile, margin),
        extent,
      );
      return opaqueOver(detail, level, [west, south, east, north]);
    };
    // NaN when no animation runs.
    const { resolution, nextResolution } = viewState;
    return (
      hides(resolution) &&
      (nextResolution === undefined || !Number.isFinite(nextResolution) || hides(nextResolution))
    );
  };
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
  const optionsOf = (layer: AvailableLayer, maxResolution?: number) => ({
    extent,
    properties: { [KIND]: layer.kind },
    source: new ListedTiles(layer, region.baseUrl, projection),
    ...(maxResolution === undefined ? {} : { maxResolution }),
  });
  if (map.detail === undefined) return [new TileLayer(optionsOf(map.base))];
  const { layer, below } = map.detail;
  return [
    new RegionalLayer(optionsOf(map.base), hiddenUnder(map.base, layer, below, extent)),
    new TileLayer(optionsOf(layer, below)),
  ];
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
