// Both animated camera moves read reduced motion at the call.
import type View from "ol/View";
import type { Extent } from "ol/extent";

// docs/ui.md section 8.
export const MOVE_DURATION_MS = 250;

export function prefersReducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

export function moveTo(view: View, centre: readonly [number, number]): void {
  if (prefersReducedMotion()) view.setCenter([...centre]);
  else view.animate({ center: [...centre], duration: MOVE_DURATION_MS });
}

export function fitTo(view: View, extent: Extent, padding: number): void {
  view.fit(extent, {
    padding: [padding, padding, padding, padding],
    duration: prefersReducedMotion() ? 0 : MOVE_DURATION_MS,
  });
}
