import type OlMap from "ol/Map";
import TileLayer from "ol/layer/Tile";
import type { Projection } from "ol/proj";
import TileImage from "ol/source/TileImage";
import type { LoadedRegion } from "../data/atlas-data.ts";
import type { LayerKind } from "../data/schema.ts";
import { availableLayers, tileGridFor, tileUrl, viewExtent } from "./region.ts";

// The layer property that marks a base layer and names its kind.
const KIND = "kind";

/**
 * One hidden layer per available manifest layer, in manifest order. A tile the
 * manifest does not list gets no URL; OpenLayers then creates it as an empty
 * tile and never loads it. The extent clips drawing and tile requests to the
 * part of the world the view may show.
 */
export function createBaseLayers(
  region: LoadedRegion,
  projection: Projection,
): ReadonlyArray<TileLayer<TileImage>> {
  const extent = viewExtent(region.manifest);
  return availableLayers(region.manifest).map(
    (layer) =>
      new TileLayer({
        visible: false,
        extent,
        properties: { [KIND]: layer.kind },
        source: new TileImage({
          projection,
          tileGrid: tileGridFor(layer),
          transition: 0,
          tileUrlFunction: ([z, x, y]) =>
            z === undefined || x === undefined || y === undefined
              ? undefined
              : tileUrl(layer, region.baseUrl, z, x, y),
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
