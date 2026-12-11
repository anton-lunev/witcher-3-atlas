import type OlMap from "ol/Map";
import type BaseLayer from "ol/layer/Base";
import type { CollectionEvent } from "ol/Collection";
import { OBJECTIVE_OVERLAY } from "../quests/objective-layer.ts";
import { PIN_OVERLAY } from "./features.ts";

// docs/ui.md section 6.22: the other pins stay readable for orientation, the asked-for ones lead.
export const DIMMED_OPACITY = 0.3;

const dims = (layer: BaseLayer, highlight: BaseLayer): boolean => {
  const overlay: unknown = layer.get("overlay");
  return layer !== highlight && (overlay === PIN_OVERLAY || overlay === OBJECTIVE_OVERLAY);
};

// Dims every other pin and quest-mark layer while `highlight` is on the map, those added later too;
// the returned function restores them.
export function dimOtherPins(map: OlMap, highlight: BaseLayer): () => void {
  const dimmed = new Set<BaseLayer>();
  const dim = (layer: BaseLayer) => {
    if (!dims(layer, highlight) || dimmed.has(layer)) return;
    dimmed.add(layer);
    layer.setOpacity(DIMMED_OPACITY);
  };
  const layers = map.getLayers();
  layers.forEach(dim);
  const added = (event: CollectionEvent<BaseLayer>) => dim(event.element);
  layers.on("add", added);
  return () => {
    layers.un("add", added);
    for (const layer of dimmed) layer.setOpacity(1);
  };
}
