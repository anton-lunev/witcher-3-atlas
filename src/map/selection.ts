// Clicks, taps, hover and keys on the map, as plain OpenLayers and DOM listeners: what is under
// the pointer decides between selecting a pin, zooming into a cluster, opening a floor and
// previewing one. The page connects the handlers to the URL and the components.
import { Predicate, Schema } from "effect";
import Feature, { type FeatureLike } from "ol/Feature";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { getHeight, getWidth } from "ol/extent";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import { unByKey } from "ol/Observable";
import type { Pixel } from "ol/pixel";
import { FloorId, type FeatureId } from "../data/schema.ts";
import { PIN_OVERLAY, clusterExtent, clusterMembers, withinRestingSprite } from "./features.ts";
import { fitTo } from "./motion.ts";

/** The value of the footprint layer's `overlay` property: this code finds the layer by it. */
export const FOOTPRINT_OVERLAY = "footprints";
/** How long the pointer rests on a floor before its preview shows. */
export const HOVER_DELAY_MS = 350;
/** CSS px left round a cluster's members when a click zooms into it. */
export const CLUSTER_FIT_PADDING = 80;
/** CSS px round the pointer within which a pin is hit. */
export const HIT_TOLERANCE = 4;

export interface PreviewTarget {
  readonly floor: FloorId;
  readonly clientX: number;
  readonly clientY: number;
  /** A tap pins the preview: hovering does not replace it and leaving the map does not hide it. */
  readonly pinned: boolean;
}

export interface MapHandlers {
  readonly floorOf: (feature: FeatureId) => FloorId | undefined;
  readonly onSelect: (feature: FeatureId | undefined) => void;
  /** One call for the floor and the entrance, so that the page changes the URL once. */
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
const isFootprintLayer = overlayIs(FOOTPRINT_OVERLAY);

interface Pointer {
  readonly touch: boolean;
  /** A button is down. */
  readonly pressed: boolean;
  readonly clientX: number;
  readonly clientY: number;
}

/** The pointer of a map event: a touch only for a touch `PointerEvent`, anything else a mouse. */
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

/** The CSS px from the point of a pin feature to `pixel`, right and down; undefined without one. */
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

/**
 * The pin feature (a cluster of one or more pins) under `pixel`. A pin hit within `HIT_TOLERANCE`
 * counts only within that tolerance of the sprite it has when not selected: the selected sprite
 * also holds the glow, drawn above the other pins, and a click on the glow is meant for what lies
 * under it. Of the pins that count, the one whose point is nearest is taken, and of equal ones the
 * first OpenLayers reports.
 */
function pinAt(map: OlMap, pixel: Pixel): FeatureLike | undefined {
  let nearest: FeatureLike | undefined;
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
        nearest = pin;
        nearestDistanceSq = distanceSq;
      }
    },
    { hitTolerance: HIT_TOLERANCE, layerFilter: isPinLayer },
  );
  return nearest;
}

/** Of the footprints under `pixel`, the floor with the lowest `minZ`, and of equal ones the smaller ID. */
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

/**
 * Listens to the map for clicks, taps, hover and Enter, and reports what they mean through
 * `handlers`. Layers are looked up at each event by their `overlay` property. The returned
 * function removes every listener and cancels a pending preview.
 */
export function attachMapInteractions(map: OlMap, handlers: MapHandlers): () => void {
  const viewport = map.getViewport();
  if (viewport === undefined) throw new Error("a map without a viewport");
  const element = map.getTargetElement();
  if (element === null || element === undefined) throw new Error("a map without a target element");
  let pending: ReturnType<typeof setTimeout> | undefined;
  // The floor the pointer rests on, whose preview is pending or shown.
  let hovered: FloorId | undefined;
  let shown: "hover" | "pinned" | undefined;
  let last: Pointer = { touch: false, pressed: false, clientX: 0, clientY: 0 };

  const cancelPending = (): void => {
    clearTimeout(pending);
    pending = undefined;
    hovered = undefined;
  };
  /** Cancels a pending preview and hides a shown one. */
  const dismiss = (): void => {
    cancelPending();
    if (shown === undefined) return;
    shown = undefined;
    handlers.onPreview(undefined);
  };

  /** The single pin under `pixel` and the floor `floorOf` gives it, or the floor under it. */
  const hoverTarget = (pixel: Pixel): FloorId | undefined => {
    const pin = pinAt(map, pixel);
    if (pin === undefined) return floorAt(map, pixel);
    const members = clusterMembers(pin);
    const [only] = members;
    return members.length === 1 && only !== undefined ? handlers.floorOf(only) : undefined;
  };

  const onPointerMove = (event: MapBrowserEvent): void => {
    if (event.dragging || shown === "pinned") return;
    const pointer = pointerOf(viewport, event);
    if (pointer.touch || pointer.pressed) return;
    last = pointer;
    const target = hoverTarget(event.pixel);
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
    const pin = pinAt(map, event.pixel);
    const members = pin === undefined ? [] : clusterMembers(pin);
    const [only] = members;
    if (pin !== undefined && members.length > 1) {
      const extent = clusterExtent(pin);
      // Pins at one position never separate: the first in source order is selected.
      if (getWidth(extent) === 0 && getHeight(extent) === 0) handlers.onSelect(only);
      else fitTo(map.getView(), extent, CLUSTER_FIT_PADDING);
      return;
    }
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
    if (shown !== "pinned") dismiss();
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
    if (!fromDialog) dismiss();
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
    map.on("movestart", dismiss),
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
    cancelPending();
  };
}
