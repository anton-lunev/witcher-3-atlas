import type { CollectionEvent } from "ol/Collection";
import type BaseLayer from "ol/layer/Base";
import type OlMap from "ol/Map";
import { unByKey } from "ol/Observable";
import { PIN_OVERLAY } from "../layer-order.ts";
import { GL_DRAWS_PINS } from "../zoom-frozen-layer.ts";
import { GlPinsLayer } from "./scene.ts";

// `?pins=canvas` keeps the pins on OpenLayers' canvas, to compare the two paths.
const wanted = (): boolean => new URLSearchParams(location.search).get("pins") !== "canvas";

// Draws the map's pin layers with WebGL2 once the first one is added, where the browser has
// WebGL2; without it, or when it fails to start, the pins stay on OpenLayers' Canvas2D path.
// Returns what detaches it.
export function attachGlPins(map: OlMap): () => void {
  if (!wanted()) return () => {};
  let layer: GlPinsLayer | undefined;
  let failed = false;
  const start = (added: BaseLayer) => {
    if (layer !== undefined || failed || added.get("overlay") !== PIN_OVERLAY) return;
    try {
      layer = new GlPinsLayer();
    } catch {
      failed = true;
      return;
    }
    map.addLayer(layer);
    map.set(GL_DRAWS_PINS, true);
  };
  map.getLayers().forEach(start);
  const listener = map
    .getLayers()
    .on("add", (event: CollectionEvent<BaseLayer>) => start(event.element));
  return () => {
    unByKey(listener);
    if (layer === undefined) return;
    map.set(GL_DRAWS_PINS, false);
    map.removeLayer(layer);
    layer.dispose();
  };
}

export const glPinsLayer = (map: OlMap): GlPinsLayer | undefined =>
  map.getAllLayers().find((layer): layer is GlPinsLayer => layer instanceof GlPinsLayer);
