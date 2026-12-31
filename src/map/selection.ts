import { isDismissKey } from "../shortcuts/escape.ts";
import Feature, { type FeatureLike } from "ol/Feature";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { buffer, containsXY, type Extent } from "ol/extent";
import type { Coordinate } from "ol/coordinate";
import Circle from "ol/geom/Circle";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import { inView } from "ol/layer/Layer";
import VectorLayer from "ol/layer/Vector";
import Cluster from "ol/source/Cluster";
import type VectorSource from "ol/source/Vector";
import { unByKey } from "ol/Observable";
import type { Pixel } from "ol/pixel";
import { getPixelIndexArray } from "ol/render/canvas/ExecutorGroup";
import type ImageStyle from "ol/style/Image";
import type Style from "ol/style/Style";
import {
  apply as applyTransform,
  compose as composeTransform,
  create as createTransform,
} from "ol/transform";
import { Schema } from "effect";
import { QuestId, type Feature as AtlasFeature, type FeatureId, FloorId } from "../data/schema.ts";
import type { PlanePoint } from "../interiors/model.ts";
import {
  drawnStarts,
  glidingStarts,
  type DrawnStart,
  nudgeStart,
  setStartFocus,
  startPinStyle,
} from "../quests/objective-layer.ts";
import { sceneOf } from "./atlas-ol-map.ts";
import { OBJECTIVE_OVERLAY } from "./layer-order.ts";
import {
  CLUSTER_DISTANCE,
  PIN_OVERLAY,
  clusterFeatures,
  clusterMembers,
  collapsePins,
  drawOrder,
  hitStyles,
  isFastTravel,
  nameShown,
  pinsNear,
  setLayerHover,
  spreadClusters,
  spreadPins,
  withinRestingSprite,
} from "./features.ts";
import { PLACE_LABEL_OVERLAY } from "./place-labels.ts";
import { glNameAt, ZoomFrozenLayer } from "./zoom-frozen-layer.ts";
import { overlapping, planSpread } from "./spread.ts";

// docs/ui.md section 8.
export const HOVER_DELAY_MS = 350;
// docs/ui.md section 12.
export const HIT_TOLERANCE = 4;

// docs/ui.md section 12: how far from the pointer a start pin's picture is looked for, in CSS px.
const START_REACH = 48;

// A cluster whose card is asked for, or a pin whose name is asked for, at its point in the map
// element's CSS px.
export interface ClusterTarget {
  readonly members: ReadonlyArray<AtlasFeature>;
  readonly x: number;
  readonly y: number;
}

// A quest-start pin under the pointer, at its point in the map element's CSS px.
export interface StartTarget {
  readonly quest: QuestId;
  readonly x: number;
  readonly y: number;
}

// Hover reports each cluster the pointer enters at once; the card applies its own delays.
export interface ClusterHandlers {
  readonly onClusterHover: (cluster: ClusterTarget | undefined) => void;
  // A target pins its card open; undefined closes any card.
  readonly onClusterPin: (cluster: ClusterTarget | undefined) => void;
  // A single pin under the pointer, with one member, or undefined when the pointer leaves it.
  readonly onPinHover: (pin: ClusterTarget | undefined) => void;
  // A quest-start pin under the pointer, or undefined when the pointer leaves it.
  readonly onStartHover: (start: StartTarget | undefined) => void;
}

const NO_CLUSTER_HANDLERS: ClusterHandlers = {
  onClusterHover: () => {},
  onClusterPin: () => {},
  onPinHover: () => {},
  onStartHover: () => {},
};

export interface MapHandlers {
  // The floor an entrance pin leads to.
  readonly floorOf: (feature: FeatureId) => FloorId | undefined;
  readonly onSelect: (feature: FeatureId | undefined) => void;
  // A quest-start pin chosen on the map.
  readonly onSelectStart: (quest: QuestId, floor?: FloorId) => void;
  // A choice of an entrance goes inside: one call for the floor and the entrance, so the page
  // changes the URL once.
  readonly onGoInside: (floor: FloorId, feature: FeatureId) => void;
  readonly onEnter: () => void;
}

const overlayIs =
  (overlay: string) =>
  (layer: BaseLayer): boolean =>
    layer.get("overlay") === overlay;
const isPinLayer = overlayIs(PIN_OVERLAY);
const isObjectiveLayer = overlayIs(OBJECTIVE_OVERLAY);
const isQuestId = Schema.is(QuestId);
const isFloorId = Schema.is(FloorId);
const startFloor = (start: FeatureLike): FloorId | undefined => {
  const floor: unknown = start.get("floorId");
  return isFloorId(floor) ? floor : undefined;
};
// A restored GL context can leave a canvas renderer with the previous frame's hit boxes.
const isPlaceLabelLayer = (layer: BaseLayer): boolean =>
  layer.get("overlay") === PLACE_LABEL_OVERLAY &&
  !(layer instanceof ZoomFrozenLayer && layer.drawnByGl());

const DIALOG = 'dialog, [role="dialog"], [role="alertdialog"]';

// A card or spread gets Escape before the page, but dialogs and text fields keep their own.
export function takeMapEscape(event: KeyboardEvent): EventTarget[] | undefined {
  if (!isDismissKey(event) || event.defaultPrevented) return;
  const path = event.composedPath();
  const selector = `${DIALOG}, input, textarea, select, [contenteditable]`;
  if (path.some((node) => node instanceof Element && node.matches(selector))) return;
  event.preventDefault();
  event.stopPropagation();
  return path;
}

const isTouch = (event: MapBrowserEvent): boolean =>
  event.originalEvent instanceof PointerEvent && event.originalEvent.pointerType === "touch";

// OpenLayers' originalEvent is a PointerEvent only for pointer input; anything else counts as a mouse.
function hoverable(event: MapBrowserEvent): boolean {
  const original = event.originalEvent;
  return (
    !(original instanceof PointerEvent) ||
    (original.pointerType !== "touch" && original.buttons === 0)
  );
}

function offsetOf(
  map: OlMap,
  pixel: Pixel,
  pin: FeatureLike,
): readonly [number, number] | undefined {
  const geometry = pin instanceof Feature ? pin.getGeometry() : undefined;
  if (!(geometry instanceof Point)) return undefined;
  const [x = 0, y = 0] = map.getPixelFromCoordinate(geometry.getCoordinates());
  return [(pixel[0] ?? 0) - x, (pixel[1] ?? 0) - y];
}

interface PinHit {
  readonly pin: FeatureLike;
  readonly layer: BaseLayer;
}

const HIT_SIZE = 2 * HIT_TOLERANCE + 1;

type HitImage = ReturnType<ImageStyle["getHitDetectionImage"]>;

// An image's alpha as OpenLayers' hit detection draws it, kept per image and drawn size.
interface Mask {
  readonly alpha: Uint8ClampedArray;
  readonly width: number;
  readonly height: number;
}

const masks = new WeakMap<HitImage, Map<string, Mask>>();
let taintWarned = false;

// A cross-origin image cannot be read back: its whole box counts, as OpenLayers treats it.
function alphaOf(context: CanvasRenderingContext2D, canvas: HTMLCanvasElement): Uint8ClampedArray {
  try {
    return context
      .getImageData(0, 0, canvas.width, canvas.height)
      .data.filter((_, at) => at % 4 === 3);
  } catch (error) {
    if (!(error instanceof DOMException && error.name === "SecurityError")) throw error;
    if (!taintWarned) console.warn("a cross-origin pin image: hits use its whole box", error);
    taintWarned = true;
    return new Uint8ClampedArray(canvas.width * canvas.height).fill(255);
  }
}

function maskOf(
  source: HitImage,
  [originX, originY, width, height]: readonly [number, number, number, number],
  scaleX: number,
  scaleY: number,
): Mask {
  const key = `${originX},${originY},${width},${height},${scaleX},${scaleY}`;
  const sizes = masks.get(source);
  const known = sizes?.get(key);
  if (known !== undefined) return known;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.ceil(width * scaleX));
  canvas.height = Math.max(1, Math.ceil(height * scaleY));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (context === null) throw new Error("a canvas without a 2d context");
  context.drawImage(source, originX, originY, width, height, 0, 0, width * scaleX, height * scaleY);
  const mask = {
    alpha: alphaOf(context, canvas),
    width: canvas.width,
    height: canvas.height,
  };
  if (sizes === undefined) masks.set(source, new Map([[key, mask]]));
  else sizes.set(key, mask);
  return mask;
}

function hitsMask(mask: Mask, left: number, top: number): boolean {
  for (const index of getPixelIndexArray(HIT_TOLERANCE)) {
    const pixel = (index - 3) / 4;
    const x = (pixel % HIT_SIZE) - left;
    const y = Math.floor(pixel / HIT_SIZE) - top;
    if (x < 0 || y < 0 || x >= mask.width || y >= mask.height) continue;
    if ((mask.alpha[y * mask.width + x] ?? 0) > 0) return true;
  }
  return false;
}

// OpenLayers' pixel test for one pin (ol 10.11.0 Executor): any pixel its images draw within
// HIT_TOLERANCE of the pointer, read from masks so a GPU canvas is read back once per image.
function drawnNear(
  styles: ReadonlyArray<Style>,
  pin: FeatureLike,
  coordinate: Coordinate,
  resolution: number,
  rotation: number,
  centre?: Coordinate,
): boolean {
  const [x = 0, y = 0] = coordinate;
  const transform = composeTransform(
    createTransform(),
    HIT_TOLERANCE + 0.5,
    HIT_TOLERANCE + 0.5,
    1 / resolution,
    -1 / resolution,
    -rotation,
    -x,
    -y,
  );
  let hit = false;
  for (const style of styles) {
    const geometry = centre === undefined ? style.getGeometryFunction()(pin) : undefined;
    const at = centre ?? (geometry instanceof Point ? geometry.getCoordinates() : undefined);
    const image = style.getImage();
    const anchor = image?.getAnchor();
    const origin = image?.getOrigin();
    const size = image?.getSize();
    if (!at || !image || !anchor || !origin || !size) continue;
    const source = image.getHitDetectionImage();
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const [anchorX = 0, anchorY = 0] = anchor;
    const [originX = 0, originY = 0] = origin;
    const [centreX = 0, centreY = 0] = applyTransform(transform, at.slice());
    const width = Math.min(size[0] ?? 0, source.width - originX);
    const height = Math.min(size[1] ?? 0, source.height - originY);
    // Warm every mask even after a hit, including the cross-origin fallback.
    const mask = maskOf(source, [originX, originY, width, height], scaleX, scaleY);
    const left = Math.round(centreX - anchorX * scaleX);
    const top = Math.round(centreY - anchorY * scaleY);
    hit ||= hitsMask(mask, left, top);
  }
  return hit;
}

const zIndexOf = (styles: ReadonlyArray<Style>): number =>
  Math.max(0, ...styles.map((style) => style.getZIndex() ?? 0));

function travelOrder(one: FeatureLike, other: FeatureLike): number {
  const a = clusterFeatures(one);
  const b = clusterFeatures(other);
  if (a.length === 1 && b.length > 1 && isFastTravel(a[0]!.pinType)) return 1;
  if (b.length === 1 && a.length > 1 && isFastTravel(b[0]!.pinType)) return -1;
  return 0;
}

// A hit counts only within the unselected sprite: the selected one also holds the glow,
// and a click on that glow is meant for whatever lies under it (docs/ui.md section 12).
export function pinAt(map: OlMap, pixel: Pixel): PinHit | undefined {
  const scene = sceneOf(map);
  if (scene !== undefined) return scene.pinAt(pixel);
  const view = map.getView();
  const viewState = view.getState();
  const coordinate = map.getCoordinateFromPixel(pixel);
  if (coordinate === null) return undefined;
  let nearest: (PinHit & { readonly zIndex: number; readonly order: number }) | undefined;
  let nearestDistanceSq = Number.POSITIVE_INFINITY;
  // The top layer first, as OpenLayers draws and hit-tests them, so a tie goes to the top pin.
  const layers = map
    .getLayerGroup()
    .getLayerStatesArray()
    .filter((state) => inView(state, viewState) && isPinLayer(state.layer))
    .toSorted((one, other) => (one.zIndex ?? 0) - (other.zIndex ?? 0))
    .toReversed();
  for (const { layer } of layers) {
    if (!(layer instanceof VectorLayer)) continue;
    const near = pinsNear(
      layer,
      coordinate,
      viewState.resolution,
      viewState.rotation,
      HIT_TOLERANCE,
    );
    for (const pin of near) {
      const offset = offsetOf(map, pixel, pin);
      if (offset === undefined) continue;
      const [dx, dy] = offset;
      const distanceSq = dx * dx + dy * dy;
      // A fast-travel pin takes the overlap even on the group's side of centre (docs/ui.md 7.2).
      const priority = nearest?.layer === layer ? travelOrder(pin, nearest.pin) : 0;
      if (priority < 0 || (priority === 0 && distanceSq > nearestDistanceSq)) continue;
      if (!withinRestingSprite(layer, pin, dx, dy, HIT_TOLERANCE)) continue;
      const styles = hitStyles(layer, pin, viewState.resolution);
      const zIndex = zIndexOf(styles);
      // OpenLayers draws by z-index, then in draw order; on a tie the pin drawn on top wins.
      const order = drawOrder(pin);
      if (
        priority === 0 &&
        distanceSq === nearestDistanceSq &&
        (nearest?.layer !== layer ||
          zIndex < nearest.zIndex ||
          (zIndex === nearest.zIndex && order < nearest.order))
      )
        continue;
      if (!drawnNear(styles, pin, coordinate, viewState.resolution, viewState.rotation)) continue;
      nearest = { pin, layer, zIndex, order };
      nearestDistanceSq = distanceSq;
    }
  }
  return nearest === undefined ? undefined : { pin: nearest.pin, layer: nearest.layer };
}

interface StartHit {
  readonly centre: Coordinate;
  readonly start: FeatureLike;
  readonly layer: VectorLayer<VectorSource>;
}

// A start's pin stands at its point, or at an area's centre, unless a group under it moved it aside.
function startCentre(
  layer: VectorLayer<VectorSource>,
  start: FeatureLike,
  resolution: number,
): Coordinate | undefined {
  const nudged = nudgeStart(layer, start, resolution);
  if (nudged !== undefined) return nudged;
  const geometry = start instanceof Feature ? start.getGeometry() : undefined;
  if (geometry instanceof Point) return geometry.getCoordinates();
  return geometry instanceof Circle ? geometry.getCenter() : undefined;
}

function* startsNear(
  layer: VectorLayer<VectorSource>,
  extent: Extent,
  resolution: number,
): Iterable<DrawnStart> {
  const drawn = drawnStarts.get(layer);
  if (drawn !== undefined) {
    yield* drawn(extent);
    return;
  }
  // docs/ui.md 7.2: the canvas source indexes a start before it crosses up to five obstacles.
  const search = buffer(extent, 5 * START_REACH * resolution);
  const moving = glidingStarts(layer);
  for (const start of layer.getSource()?.getFeaturesInExtent(search) ?? []) {
    if (moving?.has(start)) continue;
    const style = startPinStyle(layer, start);
    const centre = startCentre(layer, start, resolution);
    if (style && centre && containsXY(extent, centre[0] ?? 0, centre[1] ?? 0))
      yield { start, centre, style };
  }
  if (moving !== undefined)
    for (const [start, centre] of moving) {
      if (!containsXY(extent, centre[0] ?? 0, centre[1] ?? 0)) continue;
      const style = startPinStyle(layer, start);
      if (style) yield { start, centre, style };
    }
}

// Only the start's picture takes hits. The glow and search circle can cover other pins.
export function startAt(map: OlMap, pixel: Pixel): StartHit | undefined {
  const scene = sceneOf(map);
  if (scene !== undefined) return scene.startAt(pixel);
  const viewState = map.getView().getState();
  const coordinate = map.getCoordinateFromPixel(pixel);
  if (coordinate === null) return undefined;
  const [x = 0, y = 0] = coordinate;
  const near = buffer([x, y, x, y], START_REACH * viewState.resolution);
  let nearest: (StartHit & { readonly distanceSq: number }) | undefined;
  for (const state of map.getLayerGroup().getLayerStatesArray()) {
    const { layer } = state;
    if (
      !isObjectiveLayer(layer) ||
      !(layer instanceof VectorLayer) ||
      !inView(state, viewState) ||
      state.opacity === 0
    )
      continue;
    for (const { start, centre, style } of startsNear(layer, near, viewState.resolution)) {
      const [cx = 0, cy = 0] = centre;
      const distanceSq = (cx - x) ** 2 + (cy - y) ** 2;
      if (nearest !== undefined && distanceSq >= nearest.distanceSq) continue;
      if (!drawnNear([style], start, coordinate, viewState.resolution, viewState.rotation, centre))
        continue;
      nearest = { start, layer, distanceSq, centre };
    }
  }
  return nearest === undefined
    ? undefined
    : { start: nearest.start, layer: nearest.layer, centre: nearest.centre };
}

function startTarget(map: OlMap, hit: StartHit): StartTarget | undefined {
  const quest: unknown = hit.start.get("quest");
  const { centre } = hit;
  if (!isQuestId(quest)) return undefined;
  const [x = 0, y = 0] = map.getPixelFromCoordinate(centre);
  return { quest, x, y };
}

function clusterTarget(map: OlMap, cluster: FeatureLike): ClusterTarget {
  const geometry = cluster instanceof Feature ? cluster.getGeometry() : undefined;
  const [x = 0, y = 0] =
    geometry instanceof Point ? map.getPixelFromCoordinate(geometry.getCoordinates()) : [];
  return { members: clusterFeatures(cluster), x, y };
}

export function attachMapInteractions(
  map: OlMap,
  handlers: MapHandlers,
  clusters: ClusterHandlers = NO_CLUSTER_HANDLERS,
): () => void {
  const viewport = map.getViewport();
  if (viewport === undefined) throw new Error("a map without a viewport");
  const element = map.getTargetElement();
  if (element === null || element === undefined) throw new Error("a map without a target element");
  // The pin or cluster under the pointer, highlighted, and the cluster whose card it asked for.
  let over: PinHit | undefined;
  let overCluster: FeatureLike | undefined;
  let overPin: FeatureLike | undefined;
  // The start under the pointer, and the one whose name shows.
  let overStart: StartHit | undefined;
  let tipStart: FeatureLike | undefined;
  // A card was asked for since the last close: it may still show, pinned, hovered or in its grace.
  let cardAsked = false;

  const pinCard = (cluster: FeatureLike): void => {
    cardAsked = true;
    clusters.onClusterPin(clusterTarget(map, cluster));
  };
  // Hover asks for a card again after this, even over the same cluster.
  const closeCard = (): void => {
    if (!cardAsked && overCluster === undefined) return;
    cardAsked = false;
    overCluster = undefined;
    clusters.onClusterPin(undefined);
  };

  // The pointer cursor and the hover glow mark what a click would take.
  const hover = (hit: PinHit | undefined): void => {
    if (over !== undefined && over.layer !== hit?.layer) setLayerHover(over.layer, undefined);
    over = hit;
    if (hit !== undefined) setLayerHover(hit.layer, hit.pin);
    element.toggleAttribute("data-over-pin", hit !== undefined || overStart !== undefined);
    // A name already on the map is not shown twice (docs/ui.md section 12).
    const count = hit === undefined ? 0 : clusterFeatures(hit.pin).length;
    const single =
      hit !== undefined && count === 1 && !nameShown(hit.layer, hit.pin) ? hit.pin : undefined;
    if (single !== overPin) {
      overPin = single;
      clusters.onPinHover(single === undefined ? undefined : clusterTarget(map, single));
    }
    const cluster = count > 1 ? hit?.pin : undefined;
    if (cluster === overCluster) return;
    overCluster = cluster;
    if (cluster !== undefined) cardAsked = true;
    clusters.onClusterHover(cluster === undefined ? undefined : clusterTarget(map, cluster));
  };

  const hoverStart = (hit: StartHit | undefined): void => {
    if (overStart !== undefined && overStart.layer !== hit?.layer)
      setStartFocus(overStart.layer, { hovered: undefined });
    overStart = hit;
    if (hit !== undefined) setStartFocus(hit.layer, { hovered: hit.start });
    if (hit?.start === tipStart) return;
    tipStart = hit?.start;
    clusters.onStartHover(hit === undefined ? undefined : startTarget(map, hit));
  };

  // Overlapping ungrouped pins spread out after the hover delay (docs/ui.md section 7.2).
  let spread:
    | {
        readonly layer: BaseLayer;
        readonly clusters: ReadonlySet<FeatureLike>;
        readonly centre: Coordinate;
        readonly reach: number;
      }
    | undefined;
  let spreadTimer: ReturnType<typeof setTimeout> | undefined;
  let waitingOn: FeatureLike | undefined;
  // A pin just chosen does not spread until the pointer leaves it.
  let quiet: FeatureLike | undefined;
  let lastPixel: Pixel | undefined;
  const cancelSpreadWait = (): void => {
    clearTimeout(spreadTimer);
    spreadTimer = undefined;
    waitingOn = undefined;
  };
  // A recluster, as a filter change makes, brings the pins home without asking.
  const openSpread = () => {
    if (spread !== undefined && spreadClusters(spread.layer).length === 0) closeSpread(false);
    return spread;
  };
  const insideSpread = (pixel: Pixel): boolean => {
    const open = openSpread();
    if (open === undefined) return false;
    const [x = 0, y = 0] = map.getPixelFromCoordinate(open.centre);
    const [px = 0, py = 0] = pixel;
    return Math.hypot(px - x, py - y) <= open.reach;
  };
  const onSpreadKey = (event: KeyboardEvent): void => {
    if (takeMapEscape(event)) closeSpread(true);
  };
  const closeSpread = (collapse: boolean): void => {
    const open = spread;
    if (open === undefined) return;
    spread = undefined;
    document.removeEventListener("keydown", onSpreadKey, { capture: true });
    if (collapse) collapsePins(open.layer);
    if (over !== undefined && open.clusters.has(over.pin)) hover(undefined);
  };
  // True when the pins under `hit` spread out.
  const spreadFrom = (hit: PinHit): boolean => {
    cancelSpreadWait();
    // The 3D view groups a pile into a card instead.
    if (sceneOf(map) !== undefined) return false;
    const pile = overlapping(map, hit.layer, hit.pin);
    const plan = planSpread(map, hit.layer, pile);
    if (plan === undefined) return false;
    closeSpread(true);
    hover(undefined);
    const resolution = map.getView().getResolution() ?? 1;
    const clusters = spreadPins(hit.layer, pile, plan.spots, resolution);
    spread = {
      layer: hit.layer,
      clusters: new Set(clusters),
      centre: plan.centre,
      reach: plan.reach,
    };
    document.addEventListener("keydown", onSpreadKey, { capture: true });
    return true;
  };
  // The hover delay before a pile spreads, restarted for each pin the pointer rests on.
  const waitToSpread = (hit: PinHit | undefined): void => {
    if (hit?.pin !== quiet) quiet = undefined;
    if (openSpread() !== undefined || hit === undefined || hit.pin === quiet) {
      cancelSpreadWait();
      return;
    }
    if (waitingOn === hit.pin) return;
    cancelSpreadWait();
    if (clusterFeatures(hit.pin).length !== 1) return;
    waitingOn = hit.pin;
    spreadTimer = setTimeout(() => {
      spreadTimer = undefined;
      waitingOn = undefined;
      if (over?.pin !== hit.pin || !spreadFrom(hit) || lastPixel === undefined) return;
      hover(pinAt(map, lastPixel));
    }, HOVER_DELAY_MS);
  };

  let hoverFrame: number | undefined;
  let pointer: MapBrowserEvent | undefined;
  const cancelHover = (): void => {
    if (hoverFrame !== undefined) cancelAnimationFrame(hoverFrame);
    hoverFrame = undefined;
    pointer = undefined;
  };
  const updateHover = (): void => {
    hoverFrame = undefined;
    if (pointer === undefined) return;
    const { pixel } = pointer;
    pointer = undefined;
    lastPixel = pixel;
    if (openSpread() !== undefined && !insideSpread(pixel)) closeSpread(true);
    // A drawn pin wins: a start on a notice board is listed on the board's card.
    const hit = pinAt(map, pixel);
    hoverStart(hit === undefined ? startAt(map, pixel) : undefined);
    hover(hit);
    waitToSpread(hit);
  };
  const onPointerMove = (event: MapBrowserEvent): void => {
    if (event.dragging || !hoverable(event)) return;
    pointer = event;
    hoverFrame ??= requestAnimationFrame(updateHover);
  };

  // A pin, name or quest start answers the first click; OpenLayers holds singleclick about 250 ms
  // for a double click. Only an empty click waits, so a double-click zoom keeps the selection.
  const chosen = (pixel: number[]) => {
    const scene = sceneOf(map);
    const hit = pinAt(map, pixel);
    const start = hit === undefined ? startAt(map, pixel) : undefined;
    const quest = start === undefined ? undefined : startTarget(map, start)?.quest;
    const pin =
      quest !== undefined
        ? undefined
        : (hit?.pin ??
          (scene === undefined
            ? (map.forEachFeatureAtPixel(pixel, (name) => name, {
                layerFilter: isPlaceLabelLayer,
              }) ?? glNameAt(map, pixel))
            : scene.nameAt(pixel)));
    return { hit, quest, pin, start };
  };
  // Pointer events report no click count, so the second click of a double click is told by time
  // and place, with OpenLayers' own 250 ms and a touch slop.
  let lastChoice: { readonly time: number; readonly pixel: number[] } | undefined;
  // OpenLayers sends click and singleclick with the same pointerdown, and a card the click opened
  // can change what lies under it by then.
  let answered: Event | undefined;
  const onClick = (event: MapBrowserEvent): void => {
    const time = event.originalEvent.timeStamp;
    const [x = 0, y = 0] = event.pixel;
    const [lastX = 0, lastY = 0] = lastChoice?.pixel ?? [];
    const repeated =
      lastChoice !== undefined &&
      time - lastChoice.time < 250 &&
      Math.hypot(x - lastX, y - lastY) < 16;
    if (repeated) return;
    // A click outside an open spread closes it; on empty map that is all it does.
    const wasSpread = openSpread() !== undefined;
    const inside = insideSpread(event.pixel);
    if (wasSpread && !inside) closeSpread(true);
    const { hit, quest, pin, start } = chosen(event.pixel);
    const consume = (): void => {
      lastChoice = { time, pixel: event.pixel };
      answered = event.originalEvent;
    };
    if (quest === undefined && pin === undefined && wasSpread) {
      consume();
      return;
    }
    // A tap has no hover, so a tap on a pile spreads it, and a second tap chooses a pin.
    if (
      isTouch(event) &&
      quest === undefined &&
      hit !== undefined &&
      !(inside && spread?.clusters.has(hit.pin) === true) &&
      spreadFrom(hit)
    ) {
      consume();
      return;
    }
    if (quest !== undefined || pin !== undefined) {
      consume();
      cancelSpreadWait();
      quiet = hit?.pin;
      closeSpread(true);
    }
    if (quest !== undefined && start !== undefined) {
      closeCard();
      handlers.onSelectStart(quest, startFloor(start.start));
      return;
    }
    if (pin === undefined) return;
    const members = clusterMembers(pin);
    const [only] = members;
    // A group's card lists its pins; choosing one zooms in only as far as the group needs
    // (docs/ui.md section 12).
    if (hit !== undefined && members.length > 1) {
      pinCard(pin);
      return;
    }
    closeCard();
    if (only === undefined) {
      handlers.onSelect(undefined);
      return;
    }
    const floor = handlers.floorOf(only);
    if (floor === undefined) handlers.onSelect(only);
    else handlers.onGoInside(floor, only);
  };
  const onSingleClick = (event: MapBrowserEvent): void => {
    if (event.originalEvent === answered) return;
    const { quest, pin } = chosen(event.pixel);
    if (quest !== undefined || pin !== undefined) return;
    closeCard();
    handlers.onSelect(undefined);
  };

  const clearHover = (): void => {
    cancelHover();
    hoverStart(undefined);
    hover(undefined);
  };
  // A moving map carries the pin away from its name, and a spread made for one zoom away from it.
  const resetHover = (collapse: boolean): void => {
    clearHover();
    cancelSpreadWait();
    closeSpread(collapse);
  };
  const onMoveStart = (): void => {
    closeCard();
    resetHover(true);
  };
  const onLeave = (): void => {
    lastPixel = undefined;
    resetHover(true);
  };
  const onDocumentKey = (event: KeyboardEvent): void => {
    if (!isDismissKey(event) || event.defaultPrevented) return;
    // The dialog may close during the keydown before the event reaches this listener.
    if (event.composedPath().some((node) => node instanceof Element && node.matches(DIALOG)))
      return;
    closeCard();
  };
  const onTargetKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || event.target !== element) return;
    event.preventDefault();
    handlers.onEnter();
  };

  const keys = [
    map.on("pointermove", onPointerMove),
    map.on("click", onClick),
    map.on("singleclick", onSingleClick),
    map.on("movestart", onMoveStart),
    // OpenLayers emits movestart during rendering, after an already queued hover can run.
    map.getView().on("propertychange", cancelHover),
  ];
  // A mouse press keeps the hover glow until the click selects or a drag moves the map
  // (owner, 2026-12-12: dropping it on press and selecting on release flickered).
  const onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === "touch") clearHover();
    else if (hoverFrame !== undefined) {
      // Settled now, so a queued hover cannot replace the card this press's click opens.
      cancelAnimationFrame(hoverFrame);
      updateHover();
    }
  };
  viewport.addEventListener("pointerleave", onLeave);
  viewport.addEventListener("pointerdown", onPointerDown);
  document.addEventListener("keydown", onDocumentKey);
  element.addEventListener("keydown", onTargetKey);
  return () => {
    unByKey(keys);
    viewport.removeEventListener("pointerleave", onLeave);
    viewport.removeEventListener("pointerdown", onPointerDown);
    document.removeEventListener("keydown", onDocumentKey);
    element.removeEventListener("keydown", onTargetKey);
    resetHover(false);
  };
}

// The resolution under which no two of the pins share a group: the least distance between two of
// them on either axis, over the grouping distance; undefined when they all lie at one spot.
export function separatingResolution(
  members: ReadonlyArray<{ readonly position: PlanePoint }>,
): number | undefined {
  let least = Number.POSITIVE_INFINITY;
  const previous: PlanePoint[] = [];
  for (const { position: a } of members) {
    for (const b of previous) {
      const apart = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
      if (apart > 0) least = Math.min(least, apart);
    }
    previous.push(a);
  }
  return Number.isFinite(least) ? least / CLUSTER_DISTANCE : undefined;
}

interface PinStop {
  readonly pin: AtlasFeature;
  readonly key: FeatureId;
  readonly position: PlanePoint;
}

function pinStopsInExtent(map: OlMap, extent: Extent): ReadonlyArray<PinStop> {
  const viewState = map.getView().getState();
  const pins = new Map<FeatureId, PinStop>();
  for (const state of map.getLayerGroup().getLayerStatesArray()) {
    if (!inView(state, viewState) || !isPinLayer(state.layer)) continue;
    const { layer } = state;
    const source = layer instanceof VectorLayer ? layer.getSource() : null;
    if (!(source instanceof Cluster)) continue;
    for (const cluster of source.getFeaturesInExtent(extent)) {
      const members = clusterFeatures(cluster);
      const geometry = cluster.getGeometry();
      // A spread moves the single pin's point. Keep the atlas feature at its real coordinates.
      const [x, y] =
        members.length === 1 && geometry instanceof Point ? geometry.getCoordinates() : [];
      for (const pin of members) {
        const position = x === undefined || y === undefined ? pin.position : { x, y };
        if (containsXY(extent, position.x, position.y))
          pins.set(pin.id, { pin, key: pin.id, position });
      }
    }
  }
  return [...pins.values()];
}

export function pinsInExtent(map: OlMap, extent: Extent): ReadonlyArray<AtlasFeature> {
  return pinStopsInExtent(map, extent).map(({ pin }) => pin);
}

interface VisibleStart {
  readonly quest: QuestId;
  readonly floor: FloorId | undefined;
  readonly position: { x: number; y: number };
}

// A drawn pin over a start wins the click, so that start is left to the pin's card (docs/ui.md section 6.20).
export function startsInExtent(map: OlMap, extent: Extent): ReadonlyArray<VisibleStart> {
  const found: VisibleStart[] = [];
  const viewState = map.getView().getState();
  for (const state of map.getLayerGroup().getLayerStatesArray()) {
    const { layer } = state;
    if (
      !isObjectiveLayer(layer) ||
      !(layer instanceof VectorLayer) ||
      !inView(state, viewState) ||
      state.opacity === 0
    )
      continue;
    for (const { start, centre } of startsNear(layer, extent, viewState.resolution)) {
      const quest: unknown = start.get("quest");
      if (!isQuestId(quest)) continue;
      const [x = 0, y = 0] = centre;
      if (pinAt(map, map.getPixelFromCoordinate(centre)) !== undefined) continue;
      found.push({ quest, floor: startFloor(start), position: { x, y } });
    }
  }
  return found;
}

type Stop =
  | PinStop
  | {
      readonly key: string;
      readonly position: PlanePoint;
      readonly start: QuestId;
      readonly floor: FloorId | undefined;
    };

// N leaves the open quest's start to its journal, which would take focus away from the map.
export function stepPin(
  map: OlMap,
  boxes: ReadonlyArray<readonly [number, number, number, number]>,
  openQuest: QuestId | undefined,
  current: string | undefined,
  direction: 1 | -1,
) {
  const extent = map.getView().calculateExtent(map.getSize());
  const stops: ReadonlyArray<Stop> = [
    ...pinStopsInExtent(map, extent),
    ...startsInExtent(map, extent)
      .filter(({ quest }) => quest !== openQuest)
      .map(({ quest, floor, position }): Stop => ({
        start: quest,
        floor,
        key: `start:${quest}`,
        position,
      })),
  ];
  const seen = new Set<string>();
  const ordered = stops
    .filter(({ position }) => {
      const [x = 0, y = 0] = map.getPixelFromCoordinate([position.x, position.y]) ?? [];
      return !boxes.some(
        ([left, top, right, bottom]) => x >= left && x <= right && y >= top && y <= bottom,
      );
    })
    .toSorted(
      (one, other) =>
        other.position.y - one.position.y ||
        one.position.x - other.position.x ||
        one.key.localeCompare(other.key),
    )
    // A quest with several drawn starts is one stop, at its topmost.
    .filter(({ key }) => !seen.has(key) && seen.add(key));
  const at = ordered.findIndex(({ key }) => key === current);
  const first = direction === 1 ? 0 : ordered.length - 1;
  const next = at === -1 ? first : (at + direction + ordered.length) % ordered.length;
  const stop = ordered[next];
  return stop === undefined ? undefined : { stop, index: next, total: ordered.length };
}
