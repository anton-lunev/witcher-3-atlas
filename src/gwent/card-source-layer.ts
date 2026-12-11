import Feature from "ol/Feature";
import { asArray } from "ol/color";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import CircleStyle from "ol/style/Circle";
import Fill from "ol/style/Fill";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import { PIN_LAYER_Z, PLACE_LABEL_LAYER_Z } from "../map/layer-order.ts";
import { readMapTokens } from "../map/tokens.ts";

// docs/ui.md §6.21: the ring round a chosen card's place, under its pin.
const RING_RADIUS = 22;
const RING_WIDTH = 3;
const FILL_ALPHA = 0.3;
export const CARD_SOURCE_OVERLAY = "card-sources";

const styles = new WeakMap<VectorLayer<VectorSource>, Style>();

function ringStyle(layer: VectorLayer<VectorSource>): Style {
  const known = styles.get(layer);
  if (known !== undefined) return known;
  const { accent } = readMapTokens(document.documentElement);
  const [red = 0, green = 0, blue = 0] = asArray(accent);
  const style = new Style({
    image: new CircleStyle({
      radius: RING_RADIUS,
      fill: new Fill({ color: [red, green, blue, FILL_ALPHA] }),
      stroke: new Stroke({ color: accent, width: RING_WIDTH }),
    }),
  });
  styles.set(layer, style);
  return style;
}

export function createCardSourceLayer(): VectorLayer<VectorSource> {
  const layer: VectorLayer<VectorSource> = new VectorLayer({
    source: new VectorSource(),
    // Between the place names and the pins, so each pin sits inside its ring.
    zIndex: (PIN_LAYER_Z + PLACE_LABEL_LAYER_Z) / 2,
    properties: { overlay: CARD_SOURCE_OVERLAY },
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    style: () => ringStyle(layer),
  });
  return layer;
}

export function setCardSourcePoints(
  layer: VectorLayer<VectorSource>,
  points: ReadonlyArray<readonly [number, number]>,
): void {
  const source = layer.getSource();
  source?.clear(true);
  source?.addFeatures(points.map(([x, y]) => new Feature(new Point([x, y]))));
}

export function refreshCardSourceTokens(layer: VectorLayer<VectorSource>): void {
  styles.delete(layer);
  layer.changed();
}
