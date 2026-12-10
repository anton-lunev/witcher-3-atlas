import type { FeatureLike } from "ol/Feature";
import VectorLayer from "ol/layer/Vector";
import type Cluster from "ol/source/Cluster";
import type Style from "ol/style/Style";
import type { Feature } from "../data/schema.ts";
import { PLACE_LABEL_LAYER_Z } from "./layer-order.ts";
import { PIN_RENDER_BUFFER } from "./features.ts";

export const PLACE_LABEL_OVERLAY = "place-labels";

// docs/ui.md section 7.6.
const MAX_RESOLUTION = 2;
const FAST_TRAVEL_MAX_RESOLUTION = 4;

interface Place {
  readonly feature: Feature;
  readonly text: string;
  readonly active: boolean;
}

const fastTravel = ({ feature }: Place): boolean =>
  feature.pinType === "RoadSign" || feature.pinType === "Harbor";

const order = (place: Place | undefined): number =>
  place === undefined ? 2 : place.active ? -1 : fastTravel(place) ? 0 : 1;

export function createPlaceLabels(
  source: Cluster,
  placeOf: (pin: FeatureLike) => Place | undefined,
  styleOf: (pin: FeatureLike, name: string) => Style,
): VectorLayer<Cluster> {
  return new VectorLayer({
    source,
    zIndex: PLACE_LABEL_LAYER_Z,
    properties: { overlay: PLACE_LABEL_OVERLAY },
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
      if (place === undefined) return;
      const limit = fastTravel(place) ? FAST_TRAVEL_MAX_RESOLUTION : MAX_RESOLUTION;
      if (place.active || resolution <= limit) return styleOf(feature, place.text);
    },
  });
}
