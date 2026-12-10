// Both animated camera moves read reduced motion at the call.
import type View from "ol/View";

// docs/ui.md section 8.
export const MOVE_DURATION_MS = 250;

export function prefersReducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function moveTo(view: View, centre: readonly [number, number]): void {
  if (prefersReducedMotion()) view.setCenter([...centre]);
  else view.animate({ center: [...centre], duration: MOVE_DURATION_MS });
}

// One zoom level in or out about the centre, as the wheel steps; nothing past either limit.
export function zoomBy(view: View, delta: 1 | -1): void {
  const current = view.getZoom();
  if (current === undefined) return;
  const zoom = view.getConstrainedZoom(current + delta, delta);
  if (zoom === undefined || zoom === current) return;
  view.cancelAnimations();
  if (prefersReducedMotion()) view.setZoom(zoom);
  else view.animate({ zoom, duration: MOVE_DURATION_MS });
}
