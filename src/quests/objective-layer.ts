// The quest marker layer: one OpenLayers feature per marker of `mapMarkers`, drawn in the quest
// colour. The markers are plain data; the styles are made from the page's tokens on the first draw
// after the layer is made or its tokens are refreshed.
import Feature, { type FeatureLike } from "ol/Feature";
import { asArray } from "ol/color";
import Circle from "ol/geom/Circle";
import type Geometry from "ol/geom/Geometry";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import CircleStyle from "ol/style/Circle";
import Fill from "ol/style/Fill";
import Stroke from "ol/style/Stroke";
import Style from "ol/style/Style";
import { OBJECTIVE_LAYER_Z } from "../map/layer-order.ts";
import { readMapTokens, type MapTokens } from "../map/tokens.ts";
import type { Marker } from "./model.ts";

/** The pin radius circle's fill alpha (docs/ui.md section 7.2). */
const AREA_ALPHA = 0.298;
/** CSS px. */
const DOT_RADIUS = 6;
const LINE_WIDTH = 2;
const LINE_DASH = [6, 4];

/** Each kind's style, plain and conditional. */
type ObjectiveStyles = Readonly<Record<Marker["kind"], readonly [Style, Style]>>;

function stylesOf(tokens: MapTokens): ObjectiveStyles {
  const [red = 0, green = 0, blue = 0] = asArray(tokens.quest);
  const translucent = [red, green, blue, AREA_ALPHA];
  const stroke = (colour: string, conditional: boolean): Stroke =>
    new Stroke({
      color: colour,
      width: LINE_WIDTH,
      ...(conditional ? { lineDash: LINE_DASH } : {}),
    });
  const area = (conditional: boolean): Style =>
    new Style({
      fill: new Fill({ color: translucent }),
      stroke: stroke(tokens.quest, conditional),
    });
  const point = (conditional: boolean): Style =>
    new Style({
      image: new CircleStyle({
        radius: DOT_RADIUS,
        fill: new Fill({ color: tokens.quest }),
        stroke: stroke(tokens.outline, conditional),
      }),
    });
  const mobile = (conditional: boolean): Style =>
    new Style({
      image: new CircleStyle({ radius: DOT_RADIUS, stroke: stroke(tokens.quest, conditional) }),
    });
  return {
    area: [area(false), area(true)],
    point: [point(false), point(true)],
    mobile: [mobile(false), mobile(true)],
  };
}

function isKind(kind: unknown): kind is Marker["kind"] {
  return kind === "point" || kind === "area" || kind === "mobile";
}

/** An area is a circle of its radius in map units, which are metres; every other marker is a point. */
function featureOf(marker: Marker): Feature<Geometry> {
  const { x, y } = marker.position;
  return new Feature({
    geometry: marker.kind === "area" ? new Circle([x, y], marker.radius) : new Point([x, y]),
    kind: marker.kind,
    source: marker.source,
    quest: marker.quest,
    conditional: marker.conditional,
  });
}

/** Each quest layer's styles, made on its first draw; no entry until then. */
const layerStyles = new WeakMap<VectorLayer<VectorSource>, ObjectiveStyles>();

export function createObjectiveLayer(markers: ReadonlyArray<Marker>): VectorLayer<VectorSource> {
  const layer: VectorLayer<VectorSource> = new VectorLayer({
    source: new VectorSource({ features: markers.map(featureOf) }),
    zIndex: OBJECTIVE_LAYER_Z,
    style: (feature: FeatureLike): Style | undefined => {
      const kind: unknown = feature.get("kind");
      if (!isKind(kind)) return undefined;
      let styles = layerStyles.get(layer);
      if (styles === undefined) {
        styles = stylesOf(readMapTokens(document.documentElement));
        layerStyles.set(layer, styles);
      }
      return styles[kind][feature.get("conditional") === true ? 1 : 0];
    },
  });
  return layer;
}

/** Makes the layer's styles again from the page's current tokens, as `refreshLayerTokens` does for pins. */
export function refreshObjectiveTokens(layer: VectorLayer<VectorSource>): void {
  layerStyles.delete(layer);
  layer.changed();
}

export function setObjectiveMarkers(
  layer: VectorLayer<VectorSource>,
  markers: ReadonlyArray<Marker>,
): void {
  const source = layer.getSource();
  if (source === null) return;
  // Quietly: `addFeatures` raises the one change event that repaints the layer.
  source.clear(true);
  source.addFeatures(markers.map(featureOf));
}
