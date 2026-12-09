import { load } from "ol/Image";
import type OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import type { Projection } from "ol/proj";
import ImageTile from "ol/source/ImageTile";
import TileState from "ol/TileState";
import type { LoadedRegion } from "../data/atlas-data.ts";
import type { LayerKind, RegionManifest } from "../data/schema.ts";
import {
  availableLayers,
  tileGridFor,
  tileUrl,
  viewExtent,
  type AvailableLayer,
} from "./region.ts";

// The layer property that marks a base layer and names its kind.
const KIND = "kind";

/**
 * A layer's tiles, of which only the ones the manifest lists are ever loaded.
 *
 * Any other cell gets a tile that is loaded and empty from the start: never
 * queued (`ol/renderer/canvas/TileLayer.js` 624 in ol 10.11.0), never
 * requested, never an error, and drawn as nothing (1092-1097). Being loaded, it
 * needs no stand-in (846-852) and keeps the coarser tile that stands in for its
 * loading neighbours out of its cell (961-1004). Returning `null` would leave
 * the cell to that stand-in until the neighbours load. `getTile` is an
 * `@override` in OpenLayers, not `@api`; `setState` is `@api`. Check both when
 * `ol` moves.
 */
class ListedTiles extends ImageTile {
  readonly #urlAt: (z: number, x: number, y: number) => string | undefined;

  constructor(layer: AvailableLayer, baseUrl: string, projection: Projection) {
    const urlAt = (z: number, x: number, y: number) => tileUrl(layer, baseUrl, z, x, y);
    super({
      projection,
      tileGrid: tileGridFor(layer),
      transition: 0,
      wrapX: false,
      // Its own `Image`, without `crossOrigin`: the `url` option would set it to
      // "anonymous", and the tiles are same-origin.
      loader: (z, x, y) => {
        const url = urlAt(z, x, y);
        return url === undefined
          ? Promise.reject(new Error(`The manifest lists no tile ${z}/${x}/${y}`))
          : load(new Image(), url);
      },
    });
    this.#urlAt = urlAt;
  }

  override getTile(...args: Parameters<ImageTile["getTile"]>): ReturnType<ImageTile["getTile"]> {
    const tile = super.getTile(...args);
    const [z, x, y] = args;
    if (tile !== null && this.#urlAt(z, x, y) === undefined) tile.setState(TileState.LOADED);
    return tile;
  }
}

/**
 * Where a base layer is drawn: the region's bounds, the game's visible
 * rectangle, which also hides the artwork's border. Bounds without area have
 * nothing to clip to, so the layer takes the view's extent.
 */
function layerExtent(manifest: RegionManifest): [number, number, number, number] {
  const { minX, minY, maxX, maxY } = manifest.bounds;
  return minX < maxX && minY < maxY ? [minX, minY, maxX, maxY] : viewExtent(manifest);
}

/**
 * One hidden layer per available manifest layer, in manifest order, with
 * {@link ListedTiles}. The extent ({@link layerExtent}) clips drawing and tile
 * requests to the region's bounds.
 */
export function createBaseLayers(
  region: LoadedRegion,
  projection: Projection,
): ReadonlyArray<TileLayer<ImageTile>> {
  const extent = layerExtent(region.manifest);
  return availableLayers(region.manifest).map(
    (layer) =>
      new TileLayer({
        visible: false,
        extent,
        properties: { [KIND]: layer.kind },
        source: new ListedTiles(layer, region.baseUrl, projection),
      }),
  );
}

/** Shows the base layer of `kind` and hides the other base layers; other layers are left alone. */
export function showBaseLayer(map: OlMap, kind: LayerKind | undefined): void {
  for (const layer of map.getLayers().getArray()) {
    const layerKind: unknown = layer.get(KIND);
    if (layerKind !== undefined) layer.setVisible(layerKind === kind);
  }
}
