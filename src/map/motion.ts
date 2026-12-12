// Animated camera moves read reduced motion at the call.
import { easeOut } from "ol/easing";
import type View from "ol/View";

// docs/ui.md section 8.
export const MOVE_DURATION_MS = 250;
// docs/ui.md section 8.
export const ZOOM_DURATION_MS = 120;

const zoomTargets = new WeakMap<View, number>();

// OpenLayers defers animation callbacks. Its animating hint drops synchronously, even when
// another input cancels a zoom and starts a new one in the same turn.
export function onZoomEnd(view: View, clear: () => void): void {
  if (!view.getAnimating()) return clear();
  const stopped = () => {
    if (view.getAnimating()) return;
    view.un("change", stopped);
    clear();
  };
  view.on("change", stopped);
}

export function prefersReducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function moveTo(view: View, centre: readonly [number, number]): void {
  zoomTargets.delete(view);
  if (prefersReducedMotion()) view.setCenter([...centre]);
  else view.animate({ center: [...centre], duration: MOVE_DURATION_MS });
}

export function moveAndZoomTo(view: View, centre: readonly [number, number], zoom: number): void {
  zoomTargets.delete(view);
  if (prefersReducedMotion()) {
    view.setCenter([...centre]);
    view.setZoom(zoom);
  } else view.animate({ center: [...centre], zoom, duration: MOVE_DURATION_MS });
}

// One zoom level in or out about the centre; rapid clicks stack onto the in-flight target.
export function zoomBy(view: View, delta: 1 | -1): void {
  const base = view.getAnimating() ? (zoomTargets.get(view) ?? view.getZoom()) : view.getZoom();
  if (base === undefined) return;
  const zoom = view.getConstrainedZoom(base + delta, delta);
  if (zoom === undefined) return;
  // At the limit, or already heading there: an in-flight pan carries on.
  if (zoom === base) return;
  view.cancelAnimations();
  if (prefersReducedMotion()) {
    zoomTargets.delete(view);
    view.setZoom(zoom);
  } else {
    zoomTargets.set(view, zoom);
    view.animate({ zoom, duration: ZOOM_DURATION_MS, easing: easeOut });
    onZoomEnd(view, () => zoomTargets.delete(view));
  }
}
