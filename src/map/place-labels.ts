import type { FeatureLike } from "ol/Feature";
import VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import Fill from "ol/style/Fill";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import Text from "ol/style/Text";
import { plainGameText } from "../data/names.ts";
import type { Feature } from "../data/schema.ts";
import { PLACE_LABEL_LAYER_Z } from "./layer-order.ts";
import { PIN_RENDER_BUFFER } from "./features.ts";
import { readMapTokens } from "./tokens.ts";

// docs/ui.md section 7.6.
const MAX_RESOLUTION = 2;
const LABEL_GAP = 4;

function priority(feature: Feature): number {
  if (feature.pinType === "RoadSign" || feature.pinType === "Harbor") return 0;
  switch (feature.pinType.toLowerCase()) {
    case "city":
      return 1;
    case "town":
    case "rescuingtown":
      return 2;
    case "settlement":
    case "village":
      return 3;
    default:
      return 4;
  }
}

interface Place {
  readonly feature: Feature;
  readonly text: string;
  readonly active: boolean;
}

const order = (place: Place | undefined): number =>
  place === undefined ? 5 : place.active ? -1 : priority(place.feature);

export function createPlaceLabels(
  source: Cluster,
  placeOf: (pin: FeatureLike) => Place | undefined,
  pinBottom: (pin: FeatureLike) => number,
): { readonly layer: VectorLayer<Cluster>; readonly refresh: () => void } {
  const root = document.documentElement;
  const styles = new Map<string, Style>();
  let tokens = readMapTokens(root);
  let fontSize = Number.parseFloat(getComputedStyle(root).fontSize);
  const layer = new VectorLayer({
    source,
    zIndex: PLACE_LABEL_LAYER_Z,
    properties: { overlay: "place-labels" },
    declutter: "place-names",
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    renderBuffer: PIN_RENDER_BUFFER,
    renderOrder: (left, right) => {
      const a = placeOf(left);
      const b = placeOf(right);
      return order(a) - order(b) || (a?.feature.id ?? "").localeCompare(b?.feature.id ?? "");
    },
    style: (feature, resolution) => {
      const place = placeOf(feature);
      if (place === undefined || (!place.active && resolution > MAX_RESOLUTION)) return;
      const offsetY = Math.ceil(pinBottom(feature)) + LABEL_GAP;
      const key = `${offsetY}|${place.text}`;
      let style = styles.get(key);
      if (style === undefined) {
        style = new Style({
          text: new Text({
            text: plainGameText(place.text).replaceAll(/\s+/gu, " ").trim(),
            font: `${fontSize * tokens.fontScale}px ${tokens.font}`,
            fill: new Fill({ color: tokens.label }),
            stroke: new Stroke({ color: tokens.shadow, width: 2 }),
            textBaseline: "top",
            offsetY,
            padding: [LABEL_GAP, LABEL_GAP, LABEL_GAP, LABEL_GAP],
          }),
        });
        styles.set(key, style);
      }
      return style;
    },
  });
  return {
    layer,
    refresh: () => {
      tokens = readMapTokens(root);
      fontSize = Number.parseFloat(getComputedStyle(root).fontSize);
      styles.clear();
      layer.changed();
    },
  };
}
