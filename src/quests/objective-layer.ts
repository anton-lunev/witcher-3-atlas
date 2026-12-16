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
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import {
  clusterFeatures,
  PIN_OVERLAY,
  pinGroupRevision,
  pinInkBox,
  pinsNearExtent,
} from "../map/features.ts";
import { easeOut } from "ol/easing";
import { prefersReducedMotion } from "../map/motion.ts";
import { GLIDE_MS } from "../map/pin-motion.ts";
import { OBJECTIVE_LAYER_Z, OBJECTIVE_OVERLAY } from "../map/layer-order.ts";
import type { PinArtSet } from "../map/pin-art.ts";
import { FOUND_OPACITY } from "../map/pin-symbols.ts";
import type { IndoorAt, LevelBadge } from "../interiors/plans.ts";
import type { FloorId, QuestId } from "../data/schema.ts";
import type { Extent } from "ol/extent";
import type { Coordinate } from "ol/coordinate";
import type { EventsKey } from "ol/events";
import type BaseLayer from "ol/layer/Base";
import { unByKey } from "ol/Observable";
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
import { SameOriginIcon } from "../map/same-origin-icon.ts";
import { ZoomFrozenLayer } from "../map/zoom-frozen-layer.ts";
import { markersOnLevels, type Marker } from "./model.ts";
import { TYPE_MARK_KEYS } from "./QuestTypeFilter.tsx";

// The map's radius-circle fill comes from the game art in docs/ui.md section 7.2.
const AREA_ALPHA = 0.298;
const DOT_RADIUS = 6;
const LINE_WIDTH = 2;
const LINE_DASH = [6, 4];
// Drawn over the other starts, as a chosen pin is over the other pins.
const FOCUS_Z = 1;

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
    floorId: marker.floorId,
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
// group's badge, where the last nudgeStart for it put it.
const markPoint = (feature: FeatureLike) => {
  const nudged = nudges.get(feature)?.last;
  return nudged === undefined ? (centreOf(feature) ?? feature.getGeometry()) : new Point(nudged);
};

interface Glide {
  readonly from: Coordinate;
  readonly to: Coordinate;
  readonly start: number;
  readonly drawn: Coordinate;
}

interface Builds {
  time: number;
  reduced: boolean | undefined;
  previous: Map<FeatureLike, Glide>;
  current: Map<FeatureLike, Glide>;
  moving: Map<FeatureLike, Coordinate>;
}
const layerBuilds = new WeakMap<VectorLayer<VectorSource>, Builds>();

// A large zoom can put the indexed point far outside the hit box of its gliding pin.
export function glidingStarts(
  layer: VectorLayer<VectorSource>,
): ReadonlyMap<FeatureLike, Coordinate> | undefined {
  return layerBuilds.get(layer)?.moving;
}

function glideStart(layer: VectorLayer<VectorSource>, feature: FeatureLike): void {
  const builds = layerBuilds.get(layer);
  const nudge = nudges.get(feature);
  if (builds === undefined || nudge === undefined) return;
  builds.reduced ??= prefersReducedMotion();
  const own = centreOf(feature) ?? feature.getGeometry();
  const to = nudge.last ?? (own instanceof Point ? own.getCoordinates() : undefined);
  if (to === undefined) return;
  const known = builds.previous.get(feature);
  // Restart from the last painted frame, even when a slow frame outlasts the glide.
  const same = known !== undefined && known.to[0] === to[0] && known.to[1] === to[1];
  const from = same ? known.from : (known?.drawn ?? to);
  const start = same ? known.start : builds.time;
  const elapsed = builds.time - start;
  if (known === undefined || builds.reduced || elapsed >= GLIDE_MS) {
    builds.current.set(feature, { from: to, to, start: -Infinity, drawn: to });
    return;
  }
  const t = easeOut(Math.max(0, elapsed / GLIDE_MS));
  const [x = 0, y = 0] = from;
  const drawn = [x + ((to[0] ?? 0) - x) * t, y + ((to[1] ?? 0) - y) * t];
  builds.current.set(feature, { from, to, start, drawn });
  builds.moving.set(feature, drawn);
  nudge.last = drawn;
}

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

export interface DrawnStart {
  readonly start: FeatureLike;
  readonly centre: Coordinate;
  readonly style: Style;
}

// A GL frame can still show a removed feature or a start between nudge positions.
export const drawnStarts = new WeakMap<
  VectorLayer<VectorSource>,
  (extent: Extent) => Iterable<DrawnStart>
>();

// A start's pin as it rests, without its glow: what a click or hover has to touch.
export function startPinStyle(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
): Style | undefined {
  return feature.get("source") === "start" ? pinStyle(layer, feature, "rest") : undefined;
}

const focusRevisions = new WeakMap<VectorLayer<VectorSource>, number>();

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
  focusRevisions.set(layer, (focusRevisions.get(layer) ?? 0) + 1);
  layer.changed();
}

// What a mark's style draws, by part: the GL layer fades a part that comes or goes, but never a glow.
export type MarkRole = "shape" | "glow" | "pin" | "mark" | "badge";
export interface MarkPart {
  readonly role: MarkRole;
  readonly style: Style;
}

// A mark's styles in drawing order, as the layer's style function draws them at `resolution`.
export function markParts(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
): ReadonlyArray<MarkPart> | undefined {
  const kind: unknown = feature.get("kind");
  if (!isKind(kind)) return undefined;
  nudgeStart(layer, feature, resolution);
  const parts: Array<MarkPart> = [];
  const lit = litOf(layer, feature);
  const pin = pinStyle(layer, feature, lit);
  if (pin === undefined) {
    // A chosen objective takes the pins' selection glow over its shape (docs/ui.md §6.13).
    const glow = glowStyle(layer, feature, lit);
    if (glow !== undefined) parts.push({ role: "glow", style: glow });
    parts.push({ role: "shape", style: shapeStyle(layer, feature, kind) });
  } else {
    // An area start draws its shape under its pin.
    if (kind === "area") parts.push({ role: "shape", style: shapeStyle(layer, feature, kind) });
    const glow = glowStyle(layer, feature, lit);
    if (glow !== undefined) parts.push({ role: "glow", style: glow });
    parts.push({ role: "pin", style: pin });
    const whole = layer.getMapInternal()?.getView().getMaxResolution() ?? Infinity;
    const mark = resolution * MARK_STEP > whole ? undefined : markStyle(layer, feature);
    if (mark !== undefined) parts.push({ role: "mark", style: mark });
  }
  const level: unknown = feature.get("level");
  if (isLevel(level)) parts.push({ role: "badge", style: badgeStyle(layer, level) });
  return parts;
}

function styleOf(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
): Style | Array<Style> | undefined {
  const parts = markParts(layer, feature, resolution);
  if (parts === undefined) return undefined;
  if (feature.get("source") === "start") glideStart(layer, feature);
  const [only] = parts;
  return parts.length === 1 && only !== undefined ? only.style : parts.map(({ style }) => style);
}

export function createObjectiveLayer(
  markers: ReadonlyArray<Marker>,
  art?: PinArtSet,
): VectorLayer<VectorSource> {
  const layer: VectorLayer<VectorSource> = new ZoomFrozenLayer(
    {
      source: new VectorSource({ features: markers.map(featureOf) }),
      zIndex: OBJECTIVE_LAYER_Z,
      properties: { overlay: OBJECTIVE_OVERLAY },
      // Drawn on every frame of a drag or zoom, as the pins are.
      updateWhileInteracting: true,
      style: (feature: FeatureLike, resolution: number) =>
        fadedIn(layer, feature, styleOf(layer, feature, resolution)),
    },
    0,
    (resolution) => nudgeStep(layer, resolution),
  );
  layer.on("postrender", () => {
    const builds = layerBuilds.get(layer);
    // OpenLayers can reuse a replay or build an empty one. Neither calls the style function.
    if (builds !== undefined && layer.getRenderer()?.replayGroupChanged) {
      const old = builds.previous;
      builds.previous = builds.current;
      old.clear();
      builds.current = old;
      if (builds.moving.size > 0) layer.changed();
    }
    const fading = entering.get(layer);
    if (fading === undefined) return;
    const now = Date.now();
    if (
      prefersReducedMotion() ||
      Array.from(fading.values()).every(({ at }) => now - at >= MARKER_FADE_MS)
    )
      entering.delete(layer);
    layer.changed();
  });
  if (art !== undefined) layerArt.set(layer, art);
  watchNudgeFrames(layer);
  if (markers.length > 0) markerKeys.set(layer, markerSet(markers));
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

// How the region's markers follow the indoor levels: the floor's level, and the quest whose
// markers show on every level (docs/ui.md, 6.17).
export interface MarkerLevels {
  readonly levelOf: (floor: FloorId) => IndoorAt | undefined;
  readonly quest: QuestId | undefined;
}
const regionMarkers = new WeakMap<
  VectorLayer<VectorSource>,
  { readonly markers: ReadonlyArray<Marker>; readonly levels: MarkerLevels }
>();
const shownLevels = new WeakMap<VectorLayer<VectorSource>, ReadonlyMap<string, number>>();

// With `levels`, the markers on a level the map does not draw wait until it does.
export function setObjectiveMarkers(
  layer: VectorLayer<VectorSource>,
  markers: ReadonlyArray<Marker>,
  levels?: MarkerLevels,
): void {
  if (levels === undefined) {
    regionMarkers.delete(layer);
    drawMarkers(layer, markers);
    return;
  }
  regionMarkers.set(layer, { markers, levels });
  drawMarkers(
    layer,
    markersOnLevels(markers, levels.levelOf, shownLevels.get(layer) ?? new Map(), levels.quest),
  );
}

// The levels a frame draws, set as it starts (src/map/shown-levels.ts), so the markers of a level
// show in the same frame as its plan and pins.
export function setObjectiveShownLevels(
  layer: BaseLayer,
  shown: ReadonlyMap<string, number>,
): void {
  if (!isMarkerLayer(layer)) return;
  shownLevels.set(layer, shown);
  const region = regionMarkers.get(layer);
  if (region === undefined) return;
  const { markers, levels } = region;
  drawMarkers(layer, markersOnLevels(markers, levels.levelOf, shown, levels.quest));
}

const isMarkerLayer = (layer: BaseLayer): layer is VectorLayer<VectorSource> =>
  layer instanceof VectorLayer && layer.getSource() instanceof VectorSource;

function drawMarkers(layer: VectorLayer<VectorSource>, markers: ReadonlyArray<Marker>): void {
  const source = layer.getSource();
  if (source === null) return;
  // The region hands over equal markers on every render; skip clearing and rebuilding when unchanged.
  const key = markers.map(markerKey).join(";");
  const before = markerKeys.get(layer);
  if ((before?.key ?? "") === key) return;
  const next = markerSet(markers, key);
  markerKeys.set(layer, next);
  const features = markers.map(featureOf);
  // A page's first markers stand at once; an indoor one shown later came with a level change. A
  // fade under way goes on through the next change, whose features are new.
  const now = Date.now();
  const started = new Map<string, number>();
  for (const { key: was, at } of entering.get(layer)?.values() ?? [])
    if (now - at < MARKER_FADE_MS) started.set(was, at);
  const fading = new Map<FeatureLike, { readonly key: string; readonly at: number }>();
  features.forEach((feature, at) => {
    const own = next.ids[at];
    if (own === undefined) return;
    const since =
      started.get(own) ??
      (before !== undefined && markers[at]?.floorId !== undefined && !before.known.has(own)
        ? now
        : undefined);
    if (since !== undefined) fading.set(feature, { key: own, at: since });
  });
  if (fading.size > 0) entering.set(layer, fading);
  else entering.delete(layer);
  // Batch the repaint because OpenLayers emits a change when the new markers are added.
  source.clear(true);
  source.addFeatures(features);
  marksChanged(layer);
}

// docs/ui.md, 6.17: a marker a level change shows fades in over the pins' fade time.
export const MARKER_FADE_MS = 150;
// Steps of a fade's opacity, so its copies of a style stay few.
const FADE_STEPS = 8;
const entering = new WeakMap<
  VectorLayer<VectorSource>,
  ReadonlyMap<FeatureLike, { readonly key: string; readonly at: number }>
>();
const fadedStyles = new WeakMap<Style, Map<number, Style>>();

function fadedIn(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  styles: Style | Array<Style> | undefined,
): Style | Array<Style> | undefined {
  const fade = entering.get(layer)?.get(feature);
  if (styles === undefined || fade === undefined) return styles;
  if (prefersReducedMotion()) {
    entering.delete(layer);
    return styles;
  }
  const step = Math.ceil((Math.max(0, Date.now() - fade.at) / MARKER_FADE_MS) * FADE_STEPS);
  if (step >= FADE_STEPS) return styles;
  return [styles].flat().map((style) => fadedStyle(style, Math.max(step, 1) / FADE_STEPS));
}

function fadeColour(paint: Fill | Stroke | undefined, alpha: number): void {
  const colour = paint?.getColor();
  if (!paint || !(typeof colour === "string" || Array.isArray(colour))) return;
  const rgba = asArray(colour).slice();
  rgba[3] = (rgba[3] ?? 1) * alpha;
  paint.setColor(rgba);
}

// Icon.clone() would load a canvas icon again by its uid.
function fadedStyle(style: Style, alpha: number): Style {
  let copies = fadedStyles.get(style);
  if (copies === undefined) {
    copies = new Map();
    fadedStyles.set(style, copies);
  }
  let copy = copies.get(alpha);
  if (copy === undefined) {
    const image = style.getImage();
    const opacity = (image?.getOpacity() ?? 1) * alpha;
    const faded =
      image instanceof Icon
        ? new SameOriginIcon({
            img: image.getImage(1),
            size: image.getSize() ?? undefined,
            anchor: image.getAnchor() ?? undefined,
            anchorXUnits: "pixels",
            anchorYUnits: "pixels",
            scale: image.getScale(),
            rotation: image.getRotation(),
            rotateWithView: image.getRotateWithView(),
            declutterMode: image.getDeclutterMode(),
            opacity,
          })
        : image?.clone();
    faded?.setOpacity(opacity);
    const fill = style.getFill()?.clone();
    const stroke = style.getStroke()?.clone();
    fadeColour(fill, alpha);
    fadeColour(stroke, alpha);
    copy = new Style({
      geometry: style.getGeometry() ?? undefined,
      fill,
      stroke,
      zIndex: style.getZIndex(),
      ...(faded === undefined ? {} : { image: faded }),
    });
    copies.set(alpha, copy);
  }
  return copy;
}

// A badge or progress change repaints an existing marker without restarting its fade.
function markerSet(markers: ReadonlyArray<Marker>, key = markers.map(markerKey).join(";")) {
  const ids = markers.map(({ quest, floorId, source, kind, position, radius }) =>
    [quest, floorId, source, kind, position.x, position.y, radius].join("|"),
  );
  return { key, ids, known: new Set(ids) };
}

const markerKeys = new WeakMap<VectorLayer<VectorSource>, ReturnType<typeof markerSet>>();
const markerKey = ({
  quest,
  floorId,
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
    floorId,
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
const marksChanged = (layer: VectorLayer<VectorSource>) => {
  nudgeFrames.delete(layer);
  markRevisions.set(layer, (markRevisions.get(layer) ?? 0) + 1);
};

export function markRevision(layer: VectorLayer<VectorSource>): number {
  return markRevisions.get(layer) ?? 0;
}

// Counts every change to what the marks draw but the view: the marks, their art and tokens, and the
// chosen, hovered and focused marks.
export function markLookRevision(layer: VectorLayer<VectorSource>): string {
  return `${markRevision(layer)}|${focusRevisions.get(layer) ?? 0}`;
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
// docs/ui.md §7.2: how many times the new spot is checked again for a group or another start.
const NUDGE_TRIES = 4;

// The GL layer works out the zoom steps round the view ahead (gl/quests.ts), so a start keeps the
// spots of a few resolutions; `last` is the one its geometry draws at.
const NUDGES_KEPT = 12;
interface Nudges {
  readonly spots: Map<string, Coordinate | undefined>;
  last: Coordinate | undefined;
}
const nudges = new WeakMap<FeatureLike, Nudges>();

// The visible pin layers and what the nudges depend on, read once a frame rather than per start.
interface NudgeFrame {
  readonly key: string;
  readonly rotation: number;
  readonly pinLayers: ReadonlyArray<BaseLayer>;
}
const nudgeFrames = new WeakMap<VectorLayer<VectorSource>, NudgeFrame>();
const movingResolutions = new WeakMap<VectorLayer<VectorSource>, number>();

function nudgeFrameOf(layer: VectorLayer<VectorSource>): NudgeFrame {
  const known = nudgeFrames.get(layer);
  if (known !== undefined) return known;
  const map = layer.getMapInternal();
  const rotation = map?.getView().getRotation() ?? 0;
  const pinLayers =
    map
      ?.getAllLayers()
      .filter((each) => each.get("overlay") === PIN_OVERLAY && each.getVisible()) ?? [];
  const key = [
    rotation,
    i18next.language,
    map?.getView().getMaxResolution(),
    layerArt.get(layer) === undefined,
    markRevision(layer),
    pinGroupRevision(pinLayers),
  ].join();
  const frame = { key, rotation, pinLayers };
  nudgeFrames.set(layer, frame);
  return frame;
}

// A new frame reads the pin layers again; between frames, hit tests read what the last one drew.
function watchNudgeFrames(layer: VectorLayer<VectorSource>): void {
  let listening: EventsKey | undefined;
  layer.on("propertychange", ({ key }) => {
    if (key !== "map") return;
    if (listening !== undefined) unByKey(listening);
    movingResolutions.delete(layer);
    layerBuilds.delete(layer);
    nudgeFrames.delete(layer);
    const map = layer.getMapInternal();
    if (map === null) return;
    let rest: number | undefined;
    listening = map.on("precompose", ({ frameState }) => {
      nudgeFrames.delete(layer);
      if (layer instanceof ZoomFrozenLayer && layer.drawnByGl()) layerBuilds.delete(layer);
      else {
        const builds: Builds = layerBuilds.get(layer) ?? {
          previous: new Map(),
          current: new Map(),
          moving: new Map(),
          reduced: undefined,
          time: 0,
        };
        builds.reduced = undefined;
        builds.time = frameState?.time ?? Date.now();
        builds.moving.clear();
        layerBuilds.set(layer, builds);
      }
      const view = map.getView();
      const resolution = view.getResolution();
      if (resolution === undefined) return;
      if (view.getAnimating() || view.getInteracting()) {
        const step = nudgeStep(layer, resolution);
        // A pan or the first step of a zoom keeps the last resting positions.
        const at =
          rest !== undefined && nudgeStep(layer, rest) === step
            ? rest
            : nudgeStepResolution(layer, step);
        movingResolutions.set(layer, at);
        return;
      }
      // A pinch may stop on the frame that entered a step. OpenLayers would reuse its rounded spots.
      const movingAt = movingResolutions.get(layer);
      if (movingAt !== undefined && movingAt !== resolution) layer.changed();
      movingResolutions.delete(layer);
      rest = resolution;
    });
  });
}

// docs/ui.md §7.2: in a zoom the starts are moved aside once per quarter octave, not on every frame.
const NUDGES_PER_OCTAVE = 4;

const finestOf = (layer: VectorLayer<VectorSource>) =>
  layer.getMapInternal()?.getView().getMinResolution() ?? 1;
export const nudgeStep = (layer: VectorLayer<VectorSource>, resolution: number): number =>
  Math.round(NUDGES_PER_OCTAVE * Math.log2(resolution / finestOf(layer)));

// Where a start is drawn when a group lies under it: undefined where it stands at its own point.
// Kept per nudge resolution and frame key, so the styles and the hit test read the same spot.
export function nudgeStart(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
): Coordinate | undefined {
  if (feature.get("source") !== "start") return undefined;
  const frame = nudgeFrameOf(layer);
  const at = movingResolutions.get(layer) ?? resolution;
  const key = `${at},${frame.key}`;
  let known = nudges.get(feature);
  if (known === undefined) {
    known = { spots: new Map(), last: undefined };
    nudges.set(feature, known);
  }
  let spot = known.spots.get(key);
  if (!known.spots.has(key)) {
    spot = nudgedPoint(layer, feature, at, frame, key);
    known.spots.set(key, spot);
    const [oldest] = known.spots.keys();
    if (known.spots.size > NUDGES_KEPT && oldest !== undefined) known.spots.delete(oldest);
  }
  known.last = spot;
  return spot;
}

// The resolution a zoom moves the starts aside at in a nudge step.
export const nudgeStepResolution = (layer: VectorLayer<VectorSource>, step: number): number =>
  finestOf(layer) * 2 ** (step / NUDGES_PER_OCTAVE);

// What a moved start must keep clear of: a group's ink or another start's mark, round its point.
interface Obstacle {
  readonly at: Coordinate;
  readonly box: RestingBox;
}

// A start's mark and how it lies against an obstacle when moved `shift` screen px to the left
// or right, as the map draws upright sprites on a turned view.
interface Placement extends Obstacle {
  readonly right: number;
  readonly reach: number;
  readonly pointAt: (shift: number) => Coordinate;
  readonly offset: (obstacle: Obstacle) => number;
  readonly covers: (obstacle: Obstacle, shift: number) => boolean;
}

function placementOf(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
  rotation: number,
): Placement | undefined {
  if (pinStyle(layer, feature, "rest") === undefined) return undefined;
  const mark = markBox(layer, feature, resolution);
  if (mark === undefined) return undefined;
  const [x = 0, y = 0] = mark.at;
  const [left, top, right, bottom] = mark.box;
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  const along = ([ox = 0, oy = 0]: Coordinate) => (cos * (x - ox) + sin * (y - oy)) / resolution;
  const across = ([ox = 0, oy = 0]: Coordinate) => (sin * (x - ox) - cos * (y - oy)) / resolution;
  return {
    at: mark.at,
    box: mark.box,
    right,
    reach: Math.max(-left, right, -top, bottom),
    pointAt: (shift) => [x + cos * shift * resolution, y + sin * shift * resolution],
    offset: (obstacle) => along(obstacle.at),
    covers: (obstacle, shift) => {
      const sx = along(obstacle.at) + shift;
      const sy = across(obstacle.at);
      const [inkLeft, inkTop, inkRight, inkBottom] = obstacle.box;
      return (
        sx + left < inkRight && inkLeft < sx + right && sy + top < inkBottom && inkTop < sy + bottom
      );
    },
  };
}

// Only a group of two or more pins moves a start aside; its ink box is read once per regrouping.
interface GroupSpot {
  readonly x: number;
  readonly y: number;
  readonly group: Feature;
  obstacle: Obstacle | undefined;
}

// The groups of one pin layer in square cells, made in one pass per regrouping and nudge step, so a
// start looks only in the cells its search box touches (docs/performance.md, Zoom against the
// prototype).
interface GroupGrid {
  readonly cell: number;
  readonly cells: Map<number, Map<number, Array<GroupSpot>>>;
}

const GRID_CELL_PX = 128;
// Steps of one regrouping kept: a zoom's frames and the idle builds either way of the rest.
const GRIDS_KEPT = 12;

const groupGrids = new WeakMap<
  BaseLayer,
  {
    readonly key: string;
    readonly spots: ReadonlyArray<GroupSpot>;
    readonly grids: Map<number, GroupGrid>;
  }
>();

function groupGrid(pins: BaseLayer, key: string, resolution: number): GroupGrid | undefined {
  let known = groupGrids.get(pins);
  if (known?.key !== key) {
    const source = pins instanceof VectorLayer ? pins.getSource() : null;
    if (!(source instanceof VectorSource)) return undefined;
    const spots: Array<GroupSpot> = [];
    for (const group of source.getFeatures()) {
      const geometry = group.getGeometry();
      if (!(group instanceof Feature) || !(geometry instanceof Point)) continue;
      if (clusterFeatures(group).length < 2) continue;
      const [x = 0, y = 0] = geometry.getCoordinates();
      spots.push({ x, y, group, obstacle: undefined });
    }
    known = { key, spots, grids: new Map() };
    groupGrids.set(pins, known);
  }
  let grid = known.grids.get(resolution);
  if (grid === undefined) {
    const cell = GRID_CELL_PX * resolution;
    const cells = new Map<number, Map<number, Array<GroupSpot>>>();
    for (const spot of known.spots) {
      const cx = Math.floor(spot.x / cell);
      const cy = Math.floor(spot.y / cell);
      let column = cells.get(cx);
      if (column === undefined) {
        column = new Map();
        cells.set(cx, column);
      }
      const list = column.get(cy);
      if (list === undefined) column.set(cy, [spot]);
      else list.push(spot);
    }
    grid = { cell, cells };
    known.grids.set(resolution, grid);
    const [oldest] = known.grids.keys();
    if (known.grids.size > GRIDS_KEPT && oldest !== undefined) known.grids.delete(oldest);
  }
  return grid;
}

// The groups whose points lie in the box `pinsNear` searches, compared as its tree compares them.
function groupsNear(
  { pinLayers, key }: NudgeFrame,
  at: Coordinate,
  resolution: number,
  rotation: number,
  reach: number,
): Array<Obstacle> {
  const found: Array<Obstacle> = [];
  for (const pins of pinLayers) {
    const extent = pinsNearExtent(pins, at, resolution, rotation, reach);
    const grid = extent === undefined ? undefined : groupGrid(pins, key, resolution);
    if (extent === undefined || grid === undefined) continue;
    const [minX = 0, minY = 0, maxX = 0, maxY = 0] = extent;
    const { cell, cells } = grid;
    for (let cx = Math.floor(minX / cell); cx <= Math.floor(maxX / cell); cx++) {
      const column = cells.get(cx);
      if (column === undefined) continue;
      for (let cy = Math.floor(minY / cell); cy <= Math.floor(maxY / cell); cy++) {
        for (const spot of column.get(cy) ?? []) {
          if (spot.x < minX || spot.x > maxX || spot.y < minY || spot.y > maxY) continue;
          spot.obstacle ??= { at: [spot.x, spot.y], box: pinInkBox(pins, spot.group) };
          found.push(spot.obstacle);
        }
      }
    }
  }
  return found;
}

// The points of the groups of two or more pins that a mark at `at`, reaching `reach` CSS px, may
// cover.
export function groupPointsNear(
  layer: VectorLayer<VectorSource>,
  at: Coordinate,
  resolution: number,
  reach: number,
): Array<Coordinate> {
  const frame = nudgeFrameOf(layer);
  return groupsNear(frame, at, resolution, frame.rotation, reach).map((group) => group.at);
}

// A start at its own point and the groups round it, read once a frame for it and its neighbours.
interface Standing {
  readonly key: string;
  readonly placement: Placement | undefined;
  readonly groups: ReadonlyArray<Obstacle>;
  readonly onGroup: boolean;
}
const standings = new WeakMap<FeatureLike, Standing>();

function standingOf(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
  frame: NudgeFrame,
  key: string,
): Standing {
  const { rotation, pinLayers } = frame;
  const known = standings.get(feature);
  if (known?.key === key) return known;
  const placement =
    pinLayers.length === 0 ? undefined : placementOf(layer, feature, resolution, rotation);
  const groups =
    placement === undefined
      ? []
      : groupsNear(frame, placement.at, resolution, rotation, placement.reach);
  const onGroup = placement !== undefined && groups.some((group) => placement.covers(group, 0));
  const standing = { key, placement, groups, onGroup };
  standings.set(feature, standing);
  return standing;
}

function nudgedPoint(
  layer: VectorLayer<VectorSource>,
  feature: FeatureLike,
  resolution: number,
  frame: NudgeFrame,
  key: string,
): Coordinate | undefined {
  const own = standingOf(layer, feature, resolution, frame, key);
  if (own.placement === undefined || !own.onGroup) return undefined;
  const { reach, right, pointAt, offset, covers } = own.placement;
  // The farthest left the obstacles covering the mark at `shift` push it, `most` at most.
  const passing = (obstacles: ReadonlyArray<Obstacle>, shift: number, most: number) => {
    let left = most;
    for (const obstacle of obstacles)
      if (covers(obstacle, shift))
        left = Math.min(left, obstacle.box[0] - NUDGE_GAP - (offset(obstacle) + right));
    return left;
  };
  // Other starts where they stand; one on a group moves aside as well, so it is no obstacle.
  const startsNear = ([ax = 0, ay = 0]: Coordinate): Array<Obstacle> => {
    const radius = 2 * Math.hypot(reach, reach) * resolution;
    const near = layer
      .getSource()
      ?.getFeaturesInExtent([ax - radius, ay - radius, ax + radius, ay + radius]);
    const found: Array<Obstacle> = [];
    for (const other of near ?? []) {
      if (other === feature || other.get("source") !== "start") continue;
      const { placement, onGroup } = standingOf(layer, other, resolution, frame, key);
      if (placement !== undefined && !onGroup) found.push(placement);
    }
    return found;
  };
  let shift = passing(own.groups, 0, 0);
  for (let tries = 0; tries < NUDGE_TRIES; tries++) {
    const at = pointAt(shift);
    const groups = groupsNear(frame, at, resolution, frame.rotation, reach);
    const next = passing(startsNear(at), shift, passing(groups, shift, shift));
    if (next === shift) break;
    shift = next;
  }
  return pointAt(shift);
}
