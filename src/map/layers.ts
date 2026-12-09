import type OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import type { Projection } from "ol/proj";
import ImageTile from "ol/source/ImageTile";
import type { LoadedRegion } from "../data/atlas-data.ts";
import type { LayerKind } from "../data/schema.ts";
import { availableLayers, tileGridFor, tileUrl, viewExtent } from "./region.ts";

// The layer property that marks a base layer and names its kind.
const KIND = "kind";

let transparent: HTMLCanvasElement | undefined;

/**
 * The image of every tile the manifest does not list: one transparent pixel,
 * shared. A tile loaded with it draws nothing, and OpenLayers does not stretch
 * a coarser tile into its cell, as it would for a tile that failed to load.
 */
const nothing = (): HTMLCanvasElement => {
  if (transparent === undefined) {
    transparent = document.createElement("canvas");
    transparent.width = 1;
    transparent.height = 1;
  }
  return transparent;
};

// Same-origin tiles: no `crossOrigin`, which `ImageTile` would otherwise pass as "anonymous".
const loadImage = (url: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image));
    image.addEventListener("error", () => reject(new Error(`The tile ${url} failed to load`)));
    image.src = url;
  });

/**
 * One hidden layer per available manifest layer, in manifest order. A tile the
 * manifest does not list is never requested: it loads as {@link nothing}. The
 * extent clips drawing and tile requests to the part of the world the view may show.
 */
export function createBaseLayers(
  region: LoadedRegion,
  projection: Projection,
): ReadonlyArray<TileLayer<ImageTile>> {
  const extent = viewExtent(region.manifest);
  return availableLayers(region.manifest).map(
    (layer) =>
      new TileLayer({
        visible: false,
        extent,
        properties: { [KIND]: layer.kind },
        source: new ImageTile({
          projection,
          tileGrid: tileGridFor(layer),
          transition: 0,
          wrapX: false,
          loader: (z, x, y) => {
            const url = tileUrl(layer, region.baseUrl, z, x, y);
            return url === undefined ? nothing() : loadImage(url);
          },
        }),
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
