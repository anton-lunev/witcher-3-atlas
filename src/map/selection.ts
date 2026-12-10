import Feature, { type FeatureLike } from "ol/Feature";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { getHeight, getWidth } from "ol/extent";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import { unByKey } from "ol/Observable";
import type { Pixel } from "ol/pixel";
import type { Feature as AtlasFeature, FeatureId, FloorId } from "../data/schema.ts";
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

// docs/ui.md section 8.
export const HOVER_DELAY_MS = 350;
// docs/ui.md section 12.
export const CLUSTER_FIT_PADDING = 80;
// docs/ui.md section 12.
export const HIT_TOLERANCE = 4;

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
  // The floor an entrance pin leads to.
  readonly floorOf: (feature: FeatureId) => FloorId | undefined;
  readonly onSelect: (feature: FeatureId | undefined) => void;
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

  const onPointerMove = (event: MapBrowserEvent): void => {
    if (event.dragging || !hoverable(event)) return;
    hover(pinAt(map, event.pixel));
  };

  const onSingleClick = (event: MapBrowserEvent): void => {
    const hit = pinAt(map, event.pixel);
    const pin = hit?.pin;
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
    if (only === undefined) {
      handlers.onSelect(undefined);
      return;
    }
    const floor = handlers.floorOf(only);
    if (floor === undefined) handlers.onSelect(only);
    else handlers.onGoInside(floor, only);
  };

  const onPointerLeave = (): void => {
    hover(undefined);
  };
  // A moving map carries the pin away from its name.
  const onMoveStart = (): void => {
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
    closeCard();
  };
  const onTargetKey = (event: KeyboardEvent): void => {
    if (event.key !== "Enter" || event.target !== element) return;
    event.preventDefault();
    handlers.onEnter();
  };

  const keys = [
    map.on("pointermove", onPointerMove),
    map.on("singleclick", onSingleClick),
    map.on("movestart", onMoveStart),
  ];
  viewport.addEventListener("pointerleave", onPointerLeave);
  document.addEventListener("keydown", onDocumentKey);
  element.addEventListener("keydown", onTargetKey);
  return () => {
    unByKey(keys);
    viewport.removeEventListener("pointerleave", onPointerLeave);
    document.removeEventListener("keydown", onDocumentKey);
    element.removeEventListener("keydown", onTargetKey);
    hover(undefined);
  };
}
