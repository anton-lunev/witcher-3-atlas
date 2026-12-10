import { Predicate, Schema } from "effect";
import Feature, { type FeatureLike } from "ol/Feature";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { getHeight, getWidth } from "ol/extent";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import { unByKey } from "ol/Observable";
import type { Pixel } from "ol/pixel";
import { FloorId, type Feature as AtlasFeature, type FeatureId } from "../data/schema.ts";
import {
  PIN_OVERLAY,
  clusterExtent,
  clusterFeatures,
  clusterMembers,
  isStackResolution,
  nameShown,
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

// A hit counts only within the unselected sprite: the selected one also holds the glow,
// and a click on that glow is meant for whatever lies under it (docs/ui.md section 12).
function pinAt(map: OlMap, pixel: Pixel): PinHit | undefined {
  let nearest: PinHit | undefined;
  let nearestDistanceSq = Number.POSITIVE_INFINITY;
  map.forEachFeatureAtPixel(
    pixel,
    (pin, layer) => {
      const offset = offsetOf(map, pixel, pin);
      if (offset === undefined) return;
      const [dx, dy] = offset;
      if (!withinRestingSprite(layer, pin, dx, dy, HIT_TOLERANCE)) return;
      const distanceSq = dx * dx + dy * dy;
      if (distanceSq < nearestDistanceSq) {
        nearest = { pin, layer };
        nearestDistanceSq = distanceSq;
      }
    },
    { hitTolerance: HIT_TOLERANCE, layerFilter: isPinLayer },
  );
  return nearest;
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
