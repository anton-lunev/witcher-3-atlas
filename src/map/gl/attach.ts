import type { CollectionEvent } from "ol/Collection";
import type BaseLayer from "ol/layer/Base";
import type OlMap from "ol/Map";
import { unByKey } from "ol/Observable";
import { INDOOR_OVERLAY, PIN_OVERLAY } from "../layer-order.ts";
import { GL_DRAWS_NAMES, GL_DRAWS_PINS, GL_NAME_AT } from "../zoom-frozen-layer.ts";
import { GlPinsLayer } from "./scene.ts";

// `?pins=canvas` keeps the pins on OpenLayers' canvas, to compare the two paths.
const wanted = (): boolean => new URLSearchParams(location.search).get("pins") !== "canvas";

// Wait for the first pin layer or indoor plans so other maps never allocate a WebGL context.
export function attachGlPins(map: OlMap): () => void {
  if (!wanted()) return () => {};
  let layer: GlPinsLayer | undefined;
  let failed = false;
  const start = (added: BaseLayer) => {
    const overlay: unknown = added.get("overlay");
    if (layer !== undefined || failed || (overlay !== PIN_OVERLAY && overlay !== INDOOR_OVERLAY))
      return;
    try {
      layer = new GlPinsLayer();
    } catch {
      failed = true;
      return;
    }
    map.addLayer(layer);
    map.set(GL_DRAWS_PINS, true);
    map.set(GL_DRAWS_NAMES, true);
    const named = layer;
    map.set(GL_NAME_AT, (pixel: ReadonlyArray<number>) => named.names().at(map, pixel));
  };
  map.getLayers().forEach(start);
  const listener = map
    .getLayers()
    .on("add", (event: CollectionEvent<BaseLayer>) => start(event.element));
  return () => {
    unByKey(listener);
    if (layer === undefined) return;
    map.set(GL_DRAWS_PINS, false);
    map.set(GL_DRAWS_NAMES, false);
    map.unset(GL_NAME_AT);
    map.removeLayer(layer);
    layer.dispose();
  };
}

export const glPinsLayer = (map: OlMap): GlPinsLayer | undefined =>
  map.getAllLayers().find((layer): layer is GlPinsLayer => layer instanceof GlPinsLayer);
