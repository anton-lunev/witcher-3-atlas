import i18next from "i18next";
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
import type { PinArtSet } from "../map/pin-art.ts";
import { FOUND_OPACITY } from "../map/pin-symbols.ts";
import type { LevelBadge } from "../interiors/plans.ts";
import { levelBadgeIcon, pictureIcon } from "../map/symbols.ts";
import { readMapTokens, type MapTokens } from "../map/tokens.ts";
import type { Marker } from "./model.ts";

// The map's radius-circle fill comes from the game art in docs/ui.md section 7.2.
const AREA_ALPHA = 0.298;
const DOT_RADIUS = 6;
const LINE_WIDTH = 2;
const LINE_DASH = [6, 4];

type ObjectiveStyles = Readonly<Record<Marker["kind"], readonly [Style, Style]>>;

function stylesOf(tokens: MapTokens, opacity: number): ObjectiveStyles {
  const [red = 0, green = 0, blue = 0] = asArray(tokens.quest);
  const translucent = [red, green, blue, AREA_ALPHA * opacity];
  const quest = opacity === 1 ? tokens.quest : [red, green, blue, opacity];
  const [outlineR = 0, outlineG = 0, outlineB = 0] = asArray(tokens.outline);
  const outline = opacity === 1 ? tokens.outline : [outlineR, outlineG, outlineB, opacity];
  const stroke = (colour: string | Array<number>, conditional: boolean): Stroke =>
    new Stroke({
      color: colour,
      width: LINE_WIDTH,
      ...(conditional ? { lineDash: LINE_DASH } : {}),
    });
  const area = (conditional: boolean): Style =>
    new Style({
      fill: new Fill({ color: translucent }),
      stroke: stroke(quest, conditional),
    });
  const point = (conditional: boolean): Style =>
    new Style({
      image: new CircleStyle({
        radius: DOT_RADIUS,
        fill: new Fill({ color: quest }),
        stroke: stroke(outline, conditional),
      }),
    });
  const mobile = (conditional: boolean): Style =>
    new Style({
      image: new CircleStyle({ radius: DOT_RADIUS, stroke: stroke(quest, conditional) }),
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

function featureOf(marker: Marker): Feature<Geometry> {
  const { x, y } = marker.position;
  return new Feature({
    geometry: marker.kind === "area" ? new Circle([x, y], marker.radius) : new Point([x, y]),
    kind: marker.kind,
    source: marker.source,
    quest: marker.quest,
    conditional: marker.conditional,
    found: marker.found,
    pin: marker.pin,
    level: marker.level,
  });
}

const layerStyles = new WeakMap<
  VectorLayer<VectorSource>,
  readonly [ObjectiveStyles, ObjectiveStyles]
>();
const layerArt = new WeakMap<VectorLayer<VectorSource>, PinArtSet>();
const pinStyles = new WeakMap<VectorLayer<VectorSource>, Map<string, Style | undefined>>();
const badgeStyles = new WeakMap<VectorLayer<VectorSource>, Map<string, Style>>();

// An area's badge sits at its centre, as a point's does.
// A badge sits by a point's dot and at an area's centre, beside the area's pin.
const markerCentre = (feature: FeatureLike) => centreOf(feature) ?? feature.getGeometry();

function isLevel(level: unknown): level is LevelBadge {
  return typeof level === "object" && level !== null && "number" in level && "direction" in level;
}

function badgeStyle(layer: VectorLayer<VectorSource>, level: LevelBadge): Style {
  const language = i18next.language;
  const key = `${level.direction}${level.number}|${language}`;
  let styles = badgeStyles.get(layer);
  if (styles === undefined) {
    styles = new Map();
    badgeStyles.set(layer, styles);
  }
  let style = styles.get(key);
  if (style === undefined) {
    const tokens = readMapTokens(document.documentElement);
    style = new Style({
      geometry: markerCentre,
      image: levelBadgeIcon(level, DOT_RADIUS, tokens, window.devicePixelRatio, language),
    });
    styles.set(key, style);
  }
  return style;
}

// Draws an area start's pin at its circle's centre.
const centreOf = (feature: FeatureLike): Geometry | undefined => {
  const geometry = feature.getGeometry();
  return geometry instanceof Circle ? new Point(geometry.getCenter()) : undefined;
};

// A start is the game's quest-available pin; an area start draws it over its circle, and one without art keeps its shape.
function pinStyle(layer: VectorLayer<VectorSource>, feature: FeatureLike): Style | undefined {
  const pin: unknown = feature.get("pin");
  const art = layerArt.get(layer);
  if (typeof pin !== "string" || art === undefined) {
    return undefined;
  }
  const found = feature.get("found") === true;
  const area = feature.get("kind") === "area";
  const key = `${pin}|${found}|${area}`;
  let styles = pinStyles.get(layer);
  if (styles === undefined) {
    styles = new Map();
    pinStyles.set(layer, styles);
  }
  if (!styles.has(key)) {
    const symbol = art.symbols.get(pin);
    const image = art.images.get(pin);
    styles.set(
      key,
      symbol === undefined || image === undefined
        ? undefined
        : new Style({
            image: pictureIcon(image, symbol.map, found ? FOUND_OPACITY : 1),
            ...(area ? { geometry: centreOf } : {}),
          }),
    );
  }
  return styles.get(key);
}

export function createObjectiveLayer(
  markers: ReadonlyArray<Marker>,
  art?: PinArtSet,
): VectorLayer<VectorSource> {
  const layer: VectorLayer<VectorSource> = new VectorLayer({
    source: new VectorSource({ features: markers.map(featureOf) }),
    zIndex: OBJECTIVE_LAYER_Z,
    // Drawn on every frame of a drag or zoom, as the pins are.
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    style: (feature: FeatureLike): Style | Array<Style> | undefined => {
      const kind: unknown = feature.get("kind");
      if (!isKind(kind)) return undefined;
      // An area start draws its shape under its pin.
      const pin = pinStyle(layer, feature);
      const shapes =
        pin === undefined
          ? [shapeStyle(layer, feature, kind)]
          : kind === "area"
            ? [shapeStyle(layer, feature, kind), pin]
            : [pin];
      const level: unknown = feature.get("level");
      if (isLevel(level)) return [...shapes, badgeStyle(layer, level)];
      return shapes.length === 1 ? shapes[0] : shapes;
    },
  });
  if (art !== undefined) layerArt.set(layer, art);
  return layer;
}

function shapeStyle(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  kind: Marker["kind"],
): Style {
  let styles = layerStyles.get(layer);
  if (styles === undefined) {
    const tokens = readMapTokens(document.documentElement);
    styles = [stylesOf(tokens, 1), stylesOf(tokens, FOUND_OPACITY)];
    layerStyles.set(layer, styles);
  }
  return styles[feature.get("found") === true ? 1 : 0][kind][
    feature.get("conditional") === true ? 1 : 0
  ];
}

export function setObjectiveArt(
  layer: VectorLayer<VectorSource>,
  art: PinArtSet | undefined,
): void {
  if (art === layerArt.get(layer)) return;
  if (art === undefined) layerArt.delete(layer);
  else layerArt.set(layer, art);
  pinStyles.delete(layer);
  layer.changed();
}

export function refreshObjectiveTokens(layer: VectorLayer<VectorSource>): void {
  layerStyles.delete(layer);
  badgeStyles.delete(layer);
  layer.changed();
}

export function setObjectiveMarkers(
  layer: VectorLayer<VectorSource>,
  markers: ReadonlyArray<Marker>,
): void {
  const source = layer.getSource();
  if (source === null) return;
  // Batch the repaint because OpenLayers emits a change when the new markers are added.
  source.clear(true);
  source.addFeatures(markers.map(featureOf));
}
