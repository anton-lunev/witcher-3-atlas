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
import { clusterFeatures, PIN_OVERLAY, pinInkBox, pinsNear } from "../map/features.ts";
import { OBJECTIVE_LAYER_Z } from "../map/layer-order.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { FOUND_OPACITY } from "../map/pin-symbols.ts";
import type { LevelBadge } from "../interiors/plans.ts";
import type { QuestId } from "../data/schema.ts";
import type { Coordinate } from "ol/coordinate";
import {
  HOVER_GLOW_OPACITY,
  imageBox,
  levelBadgeIcon,
  pictureIcon,
  symbolInkBox,
  typeMarkIcon,
  type RestingBox,
} from "../map/symbols.ts";
import { readMapTokens, type MapTokens } from "../map/tokens.ts";
import type { Marker } from "./model.ts";
import { TYPE_MARK_KEYS } from "./QuestTypeFilter.tsx";

// The map's radius-circle fill comes from the game art in docs/ui.md section 7.2.
const AREA_ALPHA = 0.298;
const DOT_RADIUS = 6;
const LINE_WIDTH = 2;
const LINE_DASH = [6, 4];
// Drawn over the other starts, as a chosen pin is over the other pins.
const FOCUS_Z = 1;

// The tag the map's pointer handling finds this layer by.
export const OBJECTIVE_OVERLAY = "objectives";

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
    questType: marker.questType,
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
const markStyles = new WeakMap<VectorLayer<VectorSource>, Map<string, Style | undefined>>();

// docs/ui.md §12, Quest type mark: the letter's box sits by the "!", left of its anchor and a
// little down, in CSS px; the picture's own box holds glow room, so it cannot place it.
const MARK_SIDE = 6;
const MARK_DOWN = -2;
// From the first zoom step in from the view's zoom-out limit, on any region and screen; at the
// whole view the letters crowd. A step is at least a factor of √2, so 1 % separates the two.
const MARK_STEP = 1.01;

function isQuestType(type: unknown): type is keyof typeof TYPE_MARK_KEYS {
  return typeof type === "string" && Object.hasOwn(TYPE_MARK_KEYS, type);
}

function markStyle(layer: VectorLayer<VectorSource>, feature: FeatureLike): Style | undefined {
  const type: unknown = feature.get("questType");
  const pin: unknown = feature.get("pin");
  const art = layerArt.get(layer);
  if (!isQuestType(type) || typeof pin !== "string" || art === undefined) return undefined;
  const found = feature.get("found") === true;
  const area = feature.get("kind") === "area";
  const language = i18next.language;
  const key = `${type}|${pin}|${found}|${area}|${language}`;
  let styles = markStyles.get(layer);
  if (styles === undefined) {
    styles = new Map();
    markStyles.set(layer, styles);
  }
  if (!styles.has(key)) {
    let style: Style | undefined;
    if (art.symbols.has(pin)) {
      const tokens = readMapTokens(document.documentElement);
      const icon = typeMarkIcon(
        i18next.t(TYPE_MARK_KEYS[type]),
        tokens,
        window.devicePixelRatio,
        -MARK_SIDE,
        MARK_DOWN,
      );
      icon.setOpacity(found ? FOUND_OPACITY : 1);
      style = new Style({ image: icon, geometry: markPoint });
    }
    styles.set(key, style);
  }
  return styles.get(key);
}

// The quest whose start was chosen on the map, the start under the pointer, and the objectives of
// the journal line chosen last.
interface StartFocus {
  readonly chosen: QuestId | undefined;
  readonly hovered: FeatureLike | undefined;
  readonly objectives: ReadonlyArray<string>;
}
const layerFocus = new WeakMap<VectorLayer<VectorSource>, StartFocus>();

type Lit = "rest" | "hovered" | "chosen";

function litOf(layer: VectorLayer<VectorSource>, feature: FeatureLike): Lit {
  const focus = layerFocus.get(layer);
  const source: unknown = feature.get("source");
  if (source !== "start") {
    return typeof source === "string" && (focus?.objectives.includes(source) ?? false)
      ? "chosen"
      : "rest";
  }
  if (focus?.chosen !== undefined && feature.get("quest") === focus.chosen) return "chosen";
  return focus?.hovered === feature ? "hovered" : "rest";
}

// A mark stands at its point or its area's centre, a start moved aside where it would cover a
// group's badge.
const markPoint = (feature: FeatureLike) => {
  const nudged = nudges.get(feature)?.at;
  return nudged === undefined ? (centreOf(feature) ?? feature.getGeometry()) : new Point(nudged);
};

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
      geometry: markPoint,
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
// Chosen or hovered, it takes the pins' selection glow (docs/ui.md section 7.2).
function pinStyle(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  lit: Lit = litOf(layer, feature),
): Style | undefined {
  const pin: unknown = feature.get("pin");
  const art = layerArt.get(layer);
  if (typeof pin !== "string" || art === undefined) {
    return undefined;
  }
  const found = feature.get("found") === true;
  const area = feature.get("kind") === "area";
  const key = `${pin}|${found}|${area}|${lit}`;
  let styles = pinStyles.get(layer);
  if (styles === undefined) {
    styles = new Map();
    pinStyles.set(layer, styles);
  }
  if (!styles.has(key)) {
    const symbol = art.symbols.get(pin);
    const image = art.images.get(pin);
    const zIndex = lit === "rest" ? 0 : FOCUS_Z;
    styles.set(
      key,
      symbol === undefined || image === undefined
        ? undefined
        : new Style({
            image: pictureIcon(image, symbol.map, found ? FOUND_OPACITY : 1),
            zIndex,
            geometry: markPoint,
          }),
    );
  }
  return styles.get(key);
}

function glowStyle(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  lit: Lit,
): Style | undefined {
  const glow = lit === "rest" ? undefined : layerArt.get(layer)?.glow;
  if (glow === undefined) return undefined;
  let styles = pinStyles.get(layer);
  if (styles === undefined) {
    styles = new Map();
    pinStyles.set(layer, styles);
  }
  const area = feature.get("kind") === "area";
  const key = `glow|${area}|${lit}`;
  let style = styles.get(key);
  if (style === undefined) {
    style = new Style({
      image: pictureIcon(glow.image, glow.picture, lit === "chosen" ? 1 : HOVER_GLOW_OPACITY),
      zIndex: FOCUS_Z,
      geometry: markPoint,
    });
    styles.set(key, style);
  }
  return style;
}

// A start's pin as it rests, without its glow: what a click or hover has to touch.
export function startPinStyle(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
): Style | undefined {
  return feature.get("source") === "start" ? pinStyle(layer, feature, "rest") : undefined;
}

export function setStartFocus(layer: VectorLayer<VectorSource>, focus: Partial<StartFocus>): void {
  const current = layerFocus.get(layer) ?? {
    chosen: undefined,
    hovered: undefined,
    objectives: [],
  };
  const next = { ...current, ...focus };
  if (
    next.chosen === current.chosen &&
    next.hovered === current.hovered &&
    next.objectives.join() === current.objectives.join()
  )
    return;
  layerFocus.set(layer, next);
  layer.changed();
}

export function createObjectiveLayer(
  markers: ReadonlyArray<Marker>,
  art?: PinArtSet,
): VectorLayer<VectorSource> {
  const layer: VectorLayer<VectorSource> = new VectorLayer({
    source: new VectorSource({ features: markers.map(featureOf) }),
    zIndex: OBJECTIVE_LAYER_Z,
    properties: { overlay: OBJECTIVE_OVERLAY },
    // Drawn on every frame of a drag or zoom, as the pins are.
    updateWhileInteracting: true,
    updateWhileAnimating: true,
    style: (feature: FeatureLike, resolution: number): Style | Array<Style> | undefined => {
      const kind: unknown = feature.get("kind");
      if (!isKind(kind)) return undefined;
      nudgeStart(layer, feature, resolution);
      // An area start draws its shape under its pin.
      const lit = litOf(layer, feature);
      const pin = pinStyle(layer, feature, lit);
      const glow = pin === undefined ? undefined : glowStyle(layer, feature, lit);
      const pinned = pin === undefined ? [] : glow === undefined ? [pin] : [glow, pin];
      // A chosen objective takes the pins' selection glow over its shape (docs/ui.md §6.13).
      const objectiveGlow = pin === undefined ? glowStyle(layer, feature, lit) : undefined;
      const shapes =
        pin === undefined
          ? objectiveGlow === undefined
            ? [shapeStyle(layer, feature, kind)]
            : [objectiveGlow, shapeStyle(layer, feature, kind)]
          : kind === "area"
            ? [shapeStyle(layer, feature, kind), ...pinned]
            : pinned;
      const whole = layer.getMapInternal()?.getView().getMaxResolution() ?? Infinity;
      const mark =
        pin === undefined || resolution * MARK_STEP > whole ? undefined : markStyle(layer, feature);
      const marked = mark === undefined ? shapes : [...shapes, mark];
      const level: unknown = feature.get("level");
      if (isLevel(level)) return [...marked, badgeStyle(layer, level)];
      if (marked.length !== shapes.length) return marked;
      return shapes.length === 1 ? shapes[0] : shapes;
    },
  });
  if (art !== undefined) layerArt.set(layer, art);
  markerKeys.set(layer, markers.map(markerKey).join(";"));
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
  markStyles.delete(layer);
  marksChanged(layer);
  layer.changed();
}

export function refreshObjectiveTokens(layer: VectorLayer<VectorSource>): void {
  layerStyles.delete(layer);
  badgeStyles.delete(layer);
  markStyles.delete(layer);
  marksChanged(layer);
  layer.changed();
}

export function setObjectiveMarkers(
  layer: VectorLayer<VectorSource>,
  markers: ReadonlyArray<Marker>,
): void {
  const source = layer.getSource();
  if (source === null) return;
  // The region hands over equal markers on every render; skip clearing and rebuilding when unchanged.
  const key = markers.map(markerKey).join(";");
  if (markerKeys.get(layer) === key) return;
  markerKeys.set(layer, key);
  // Batch the repaint because OpenLayers emits a change when the new markers are added.
  source.clear(true);
  source.addFeatures(markers.map(featureOf));
  marksChanged(layer);
}

const markerKeys = new WeakMap<VectorLayer<VectorSource>, string>();
const markerKey = ({
  quest,
  source,
  kind,
  position,
  radius,
  conditional,
  found,
  level,
  pin,
  questType,
}: Marker) =>
  [
    quest,
    source,
    kind,
    position.x,
    position.y,
    radius,
    conditional,
    found,
    level?.direction,
    level?.number,
    pin,
    questType,
  ].join("|");

// Counts every change to what the marks draw at rest, for the place names that keep clear of them.
const markRevisions = new WeakMap<VectorLayer<VectorSource>, number>();
const marksChanged = (layer: VectorLayer<VectorSource>) =>
  markRevisions.set(layer, (markRevisions.get(layer) ?? 0) + 1);

export function markRevision(layer: VectorLayer<VectorSource>): number {
  return markRevisions.get(layer) ?? 0;
}

// What a mark draws at rest round its point or its area's centre, in CSS px: a start's pin by its
// ink, its type letter and level badge, or an objective's dot. An area's circle is no mark.
function markBox(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
): { readonly at: Coordinate; readonly box: RestingBox } | undefined {
  const kind: unknown = feature.get("kind");
  const geometry = feature.getGeometry();
  const at =
    geometry instanceof Circle
      ? geometry.getCenter()
      : geometry instanceof Point
        ? geometry.getCoordinates()
        : undefined;
  if (!isKind(kind) || at === undefined) return undefined;
  const pin: unknown = feature.get("pin");
  const symbol = typeof pin === "string" ? layerArt.get(layer)?.symbols.get(pin) : undefined;
  const pinned = symbol !== undefined && pinStyle(layer, feature, "rest") !== undefined;
  const whole = layer.getMapInternal()?.getView().getMaxResolution() ?? Infinity;
  const mark = !pinned || resolution * MARK_STEP > whole ? undefined : markStyle(layer, feature);
  const level: unknown = feature.get("level");
  const boxes = [
    pinned
      ? symbolInkBox(symbol.viewBox)
      : kind === "area"
        ? undefined
        : imageBox(shapeStyle(layer, feature, kind)),
    mark === undefined ? undefined : imageBox(mark),
    isLevel(level) ? imageBox(badgeStyle(layer, level)) : undefined,
  ].filter((box) => box !== undefined);
  const [first, ...rest] = boxes;
  if (first === undefined) return undefined;
  const box = rest.reduce<RestingBox>(
    (all, each) => [
      Math.min(all[0], each[0]),
      Math.min(all[1], each[1]),
      Math.max(all[2], each[2]),
      Math.max(all[3], each[3]),
    ],
    first,
  );
  return { at, box };
}

// The mark where it is drawn, a start moved aside included.
export function restingMark(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
): { readonly at: Coordinate; readonly box: RestingBox } | undefined {
  const mark = markBox(layer, feature, resolution);
  if (mark === undefined) return undefined;
  return { at: nudgeStart(layer, feature, resolution) ?? mark.at, box: mark.box };
}

// docs/ui.md §7.2, Quest start beside a group: a start whose pin would cover a group of pins is
// drawn this far left of the group's ink, so the group's count stays readable and clickable.
const NUDGE_GAP = 2;

interface Nudge {
  readonly key: string;
  readonly at: Coordinate | undefined;
}
const nudges = new WeakMap<FeatureLike, Nudge>();

const pinLayersOf = (layer: VectorLayer<VectorSource>) =>
  layer
    .getMapInternal()
    ?.getAllLayers()
    .filter((each) => each.get("overlay") === PIN_OVERLAY && each.getVisible()) ?? [];

// Where a start is drawn when a group lies under it: undefined where it stands at its own point.
// Kept per resolution, turn and pin revision, so the styles and the hit test read the same spot.
export function nudgeStart(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
): Coordinate | undefined {
  if (feature.get("source") !== "start") return undefined;
  const view = layer.getMapInternal()?.getView();
  const rotation = view?.getRotation() ?? 0;
  const pinLayers = pinLayersOf(layer);
  const key = [
    resolution,
    rotation,
    layerArt.get(layer) === undefined,
    ...pinLayers.map((each) => (each instanceof VectorLayer ? each.getSource()?.getRevision() : 0)),
  ].join();
  const known = nudges.get(feature);
  if (known?.key === key) return known.at;
  const at = nudgedPoint(layer, feature, resolution, rotation, pinLayers);
  nudges.set(feature, { key, at });
  return at;
}

function nudgedPoint(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
  rotation: number,
  pinLayers: ReadonlyArray<ReturnType<typeof pinLayersOf>[number]>,
): Coordinate | undefined {
  if (pinLayers.length === 0 || pinStyle(layer, feature, "rest") === undefined) return undefined;
  const mark = markBox(layer, feature, resolution);
  if (mark === undefined) return undefined;
  const [x = 0, y = 0] = mark.at;
  const [left, top, right, bottom] = mark.box;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const reach = Math.max(-left, right, -top, bottom);
  let shift = 0;
  for (const pins of pinLayers) {
    for (const group of pinsNear(pins, mark.at, resolution, rotation, reach)) {
      const geometry = group.getGeometry();
      if (clusterFeatures(group).length < 2 || !(geometry instanceof Point)) continue;
      const [gx = 0, gy = 0] = geometry.getCoordinates();
      // The start's point in screen px from the group's, as the map draws upright sprites.
      const sx = (cos * (x - gx) + sin * (y - gy)) / resolution;
      const sy = (sin * (x - gx) - cos * (y - gy)) / resolution;
      const [inkLeft, inkTop, inkRight, inkBottom] = pinInkBox(pins, group);
      const over =
        sx + left < inkRight &&
        inkLeft < sx + right &&
        sy + top < inkBottom &&
        inkTop < sy + bottom;
      if (over) shift = Math.min(shift, inkLeft - NUDGE_GAP - (sx + right));
    }
  }
  if (shift === 0) return undefined;
  return [x + cos * shift * resolution, y + sin * shift * resolution];
}
