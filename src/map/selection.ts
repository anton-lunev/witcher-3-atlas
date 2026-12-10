import { Predicate, Schema } from "effect";
import Feature, { type FeatureLike } from "ol/Feature";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { getHeight, getWidth } from "ol/extent";
import type { Coordinate } from "ol/coordinate";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import { inView } from "ol/layer/Layer";
import VectorLayer from "ol/layer/Vector";
import { unByKey } from "ol/Observable";
import { getUid } from "ol/util";
import type { Pixel } from "ol/pixel";
import { getPixelIndexArray } from "ol/render/canvas/ExecutorGroup";
import type ImageStyle from "ol/style/Image";
import type Style from "ol/style/Style";
import {
  apply as applyTransform,
  compose as composeTransform,
  create as createTransform,
} from "ol/transform";
import { FloorId, type Feature as AtlasFeature, type FeatureId } from "../data/schema.ts";
import {
  PIN_OVERLAY,
  clusterExtent,
  clusterFeatures,
  clusterMembers,
  isStackResolution,
  nameShown,
  pinsNear,
  setLayerHover,
  withinRestingSprite,
} from "./features.ts";
import { fitTo } from "./motion.ts";
import { PLACE_LABEL_OVERLAY } from "./place-labels.ts";

export const FOOTPRINT_OVERLAY = "footprints";
// docs/ui.md section 8.
export const HOVER_DELAY_MS = 350;
// docs/ui.md section 12.
export const CLUSTER_FIT_PADDING = 80;
// docs/ui.md section 12.
export const HIT_TOLERANCE = 4;

export interface PreviewTarget {
  readonly floor: FloorId;
  readonly clientX: number;
  readonly clientY: number;
  // A tap pins it: hover does not replace it, and leaving the map does not hide it.
  readonly pinned: boolean;
}

// A cluster whose card is asked for, or a pin whose name is asked for, at its point in the map
// element's CSS px.
export interface ClusterTarget {
  readonly members: ReadonlyArray<AtlasFeature>;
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
}

const NO_CLUSTER_HANDLERS: ClusterHandlers = {
  onClusterHover: () => {},
  onClusterPin: () => {},
  onPinHover: () => {},
};

export interface MapHandlers {
  readonly floorOf: (feature: FeatureId) => FloorId | undefined;
  readonly onSelect: (feature: FeatureId | undefined) => void;
  // One call for the floor and the entrance, so the page changes the URL once.
  readonly onOpen: (floor: FloorId, feature: FeatureId | undefined) => void;
  readonly onPreview: (preview: PreviewTarget | undefined) => void;
  readonly onEnter: () => void;
}

const decodeFloorId = Schema.decodeUnknownSync(FloorId);

const overlayIs =
  (overlay: string) =>
  (layer: BaseLayer): boolean =>
    layer.get("overlay") === overlay;
const isPinLayer = overlayIs(PIN_OVERLAY);
const isPlaceLabelLayer = overlayIs(PLACE_LABEL_OVERLAY);
const isFootprintLayer = overlayIs(FOOTPRINT_OVERLAY);

interface Pointer {
  readonly touch: boolean;
  readonly pressed: boolean;
  readonly clientX: number;
  readonly clientY: number;
}

// OpenLayers' originalEvent is a PointerEvent only for pointer input; anything else counts as a mouse.
function pointerOf(viewport: HTMLElement, event: MapBrowserEvent): Pointer {
  const original = event.originalEvent;
  if (original instanceof PointerEvent) {
    return {
      touch: original.pointerType === "touch",
      pressed: original.buttons !== 0,
      clientX: original.clientX,
      clientY: original.clientY,
    };
  }
  const { left, top } = viewport.getBoundingClientRect();
  return {
    touch: false,
    pressed: false,
    clientX: left + (event.pixel[0] ?? 0),
    clientY: top + (event.pixel[1] ?? 0),
  };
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
  const known = masks.get(source)?.get(key);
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
  masks.set(source, (masks.get(source) ?? new Map<string, Mask>()).set(key, mask));
  return mask;
}

// OpenLayers' pixel test for one pin (ol 10.11.0 Executor): any pixel its images draw within
// HIT_TOLERANCE of the pointer, read from masks so a GPU canvas is read back once per image.
function drawnNear(
  styles: ReadonlyArray<Style>,
  pin: FeatureLike,
  coordinate: Coordinate,
  resolution: number,
  rotation: number,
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
  const placed = styles.flatMap((style) => {
    const geometry = style.getGeometryFunction()(pin);
    const image = style.getImage();
    const anchor = image?.getAnchor();
    const origin = image?.getOrigin();
    const size = image?.getSize();
    if (!(geometry instanceof Point) || !image || !anchor || !origin || !size) return [];
    const source = image.getHitDetectionImage();
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const [anchorX = 0, anchorY = 0] = anchor;
    const [originX = 0, originY = 0] = origin;
    const [centreX = 0, centreY = 0] = applyTransform(transform, geometry.getCoordinates().slice());
    const width = Math.min(size[0] ?? 0, source.width - originX);
    const height = Math.min(size[1] ?? 0, source.height - originY);
    return [
      {
        mask: maskOf(source, [originX, originY, width, height], scaleX, scaleY),
        left: Math.round(centreX - anchorX * scaleX),
        top: Math.round(centreY - anchorY * scaleY),
      },
    ];
  });
  return getPixelIndexArray(HIT_TOLERANCE).some((index) => {
    const at = (index - 3) / 4;
    const column = at % HIT_SIZE;
    const row = Math.floor(at / HIT_SIZE);
    return placed.some(({ mask, left, top }) => {
      const maskX = column - left;
      const maskY = row - top;
      return (
        maskX >= 0 &&
        maskY >= 0 &&
        maskX < mask.width &&
        maskY < mask.height &&
        (mask.alpha[maskY * mask.width + maskX] ?? 0) > 0
      );
    });
  });
}

const zIndexOf = (styles: ReadonlyArray<Style>): number =>
  Math.max(0, ...styles.map((style) => style.getZIndex() ?? 0));

// A hit counts only within the unselected sprite: the selected one also holds the glow,
// and a click on that glow is meant for whatever lies under it (docs/ui.md section 12).
export function pinAt(map: OlMap, pixel: Pixel): PinHit | undefined {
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
    const style = layer.getStyleFunction();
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
      if (distanceSq > nearestDistanceSq) continue;
      if (!withinRestingSprite(layer, pin, dx, dy, HIT_TOLERANCE)) continue;
      const styles = [style?.(pin, viewState.resolution) ?? []].flat();
      const zIndex = zIndexOf(styles);
      // OpenLayers draws by z-index, then in creation order; on a tie the pin drawn on top wins.
      const order = Number(getUid(pin));
      if (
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

function clusterTarget(map: OlMap, cluster: FeatureLike): ClusterTarget {
  const geometry = cluster instanceof Feature ? cluster.getGeometry() : undefined;
  const [x = 0, y = 0] =
    geometry instanceof Point ? map.getPixelFromCoordinate(geometry.getCoordinates()) : [];
  return { members: clusterFeatures(cluster), x, y };
}

function floorAt(map: OlMap, pixel: Pixel): FloorId | undefined {
  let lowest: { readonly floor: FloorId; readonly minZ: number } | undefined;
  for (const footprint of map.getFeaturesAtPixel(pixel, { layerFilter: isFootprintLayer })) {
    const floor = decodeFloorId(footprint.getId());
    const minZ: unknown = footprint.get("minZ");
    if (!Predicate.isNumber(minZ)) throw new Error(`the footprint ${floor} has no minZ`);
    if (
      lowest === undefined ||
      minZ < lowest.minZ ||
      (minZ === lowest.minZ && floor < lowest.floor)
    ) {
      lowest = { floor, minZ };
    }
  }
  return lowest?.floor;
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
  let pending: ReturnType<typeof setTimeout> | undefined;
  // The floor the pointer rests on, whose preview is pending or shown.
  let hovered: FloorId | undefined;
  let shown: "hover" | "pinned" | undefined;
  let last: Pointer = { touch: false, pressed: false, clientX: 0, clientY: 0 };
  // The pin or cluster under the pointer, highlighted, and the cluster whose card it asked for.
  let over: PinHit | undefined;
  let overCluster: FeatureLike | undefined;
  let overPin: FeatureLike | undefined;
  // A card was asked for since the last close: it may still show, pinned, hovered or in its grace.
  let cardAsked = false;

  const cancelPending = (): void => {
    clearTimeout(pending);
    pending = undefined;
    hovered = undefined;
  };
  const dismiss = (): void => {
    cancelPending();
    if (shown === undefined) return;
    shown = undefined;
    handlers.onPreview(undefined);
  };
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
    element.toggleAttribute("data-over-pin", hit !== undefined);
    // A name already on the map is not shown twice (docs/ui.md section 12).
    const single =
      hit !== undefined && clusterMembers(hit.pin).length === 1 && !nameShown(hit.layer, hit.pin)
        ? hit.pin
        : undefined;
    if (single !== overPin) {
      overPin = single;
      clusters.onPinHover(single === undefined ? undefined : clusterTarget(map, single));
    }
    const cluster = hit !== undefined && clusterMembers(hit.pin).length > 1 ? hit.pin : undefined;
    if (cluster === overCluster) return;
    overCluster = cluster;
    if (cluster !== undefined) cardAsked = true;
    clusters.onClusterHover(cluster === undefined ? undefined : clusterTarget(map, cluster));
  };

  const hoverTarget = (pixel: Pixel, hit: PinHit | undefined): FloorId | undefined => {
    if (hit === undefined) return floorAt(map, pixel);
    const members = clusterMembers(hit.pin);
    const [only] = members;
    return members.length === 1 && only !== undefined ? handlers.floorOf(only) : undefined;
  };

  const onPointerMove = (event: MapBrowserEvent): void => {
    if (event.dragging) return;
    const pointer = pointerOf(viewport, event);
    if (pointer.touch || pointer.pressed) return;
    const hit = pinAt(map, event.pixel);
    hover(hit);
    if (shown === "pinned") return;
    last = pointer;
    const target = hoverTarget(event.pixel, hit);
    if (target === hovered) return;
    dismiss();
    if (target === undefined) return;
    hovered = target;
    pending = setTimeout(() => {
      pending = undefined;
      shown = "hover";
      handlers.onPreview({
        floor: target,
        clientX: last.clientX,
        clientY: last.clientY,
        pinned: false,
      });
    }, HOVER_DELAY_MS);
  };

  const onSingleClick = (event: MapBrowserEvent): void => {
    dismiss();
    const pointer = pointerOf(viewport, event);
    const hit = pinAt(map, event.pixel);
    const pin =
      hit?.pin ??
      map.forEachFeatureAtPixel(event.pixel, (name) => name, {
        layerFilter: isPlaceLabelLayer,
      });
    const members = pin === undefined ? [] : clusterMembers(pin);
    const [only] = members;
    if (hit !== undefined && pin !== undefined && members.length > 1) {
      const extent = clusterExtent(pin);
      // Pins at one position never separate, and at the split zoom only pins at about one spot
      // cluster: the card lists them (docs/ui.md section 12).
      const resolution = map.getView().getResolution() ?? Number.POSITIVE_INFINITY;
      if (
        (getWidth(extent) === 0 && getHeight(extent) === 0) ||
        isStackResolution(hit.layer, resolution)
      ) {
        pinCard(pin);
      } else {
        closeCard();
        fitTo(map.getView(), extent, CLUSTER_FIT_PADDING);
      }
      return;
    }
    closeCard();
    if (only !== undefined) {
      const floor = pointer.touch ? undefined : handlers.floorOf(only);
      if (floor === undefined) handlers.onSelect(only);
      else handlers.onOpen(floor, only);
      return;
    }
    const floor = floorAt(map, event.pixel);
    if (floor === undefined) {
      handlers.onSelect(undefined);
    } else if (pointer.touch) {
      shown = "pinned";
      handlers.onPreview({
        floor,
        clientX: pointer.clientX,
        clientY: pointer.clientY,
        pinned: true,
      });
    } else {
      handlers.onOpen(floor, undefined);
    }
  };

  // A press starts a click or a drag: the preview it would race is not started.
  const onPointerDown = (): void => {
    if (pending !== undefined) cancelPending();
  };
  const onPointerLeave = (): void => {
    hover(undefined);
    if (shown !== "pinned") dismiss();
  };
  // A moving map carries the pin away from its name.
  const onMoveStart = (): void => {
    dismiss();
    closeCard();
    if (overPin === undefined) return;
    overPin = undefined;
    clusters.onPinHover(undefined);
  };
  const onDocumentKey = (event: KeyboardEvent): void => {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    // The dialog may close during the keydown before the event reaches this listener.
    const fromDialog = event
      .composedPath()
      .some(
        (node) =>
          node instanceof Element && node.matches('dialog, [role="dialog"], [role="alertdialog"]'),
      );
    if (fromDialog) return;
    dismiss();
    closeCard();
  };
  const onTargetKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || event.target !== element) return;
    // A dialog that `onEnter` opens takes focus before the key press ends; without this, the
    // same press activates the dialog's first button.
    event.preventDefault();
    handlers.onEnter();
  };

  const keys = [
    map.on("pointermove", onPointerMove),
    map.on("singleclick", onSingleClick),
    map.on("movestart", onMoveStart),
  ];
  viewport.addEventListener("pointerdown", onPointerDown);
  viewport.addEventListener("pointerleave", onPointerLeave);
  document.addEventListener("keydown", onDocumentKey);
  element.addEventListener("keydown", onTargetKey);
  return () => {
    unByKey(keys);
    viewport.removeEventListener("pointerdown", onPointerDown);
    viewport.removeEventListener("pointerleave", onPointerLeave);
    document.removeEventListener("keydown", onDocumentKey);
    element.removeEventListener("keydown", onTargetKey);
    hover(undefined);
    dismiss();
  };
}
