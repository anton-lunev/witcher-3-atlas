// The only two places in the app that move the camera with an animation; both respect the
// reader's wish for reduced motion, read at each call.
import type View from "ol/View";
import type { Extent } from "ol/extent";

/** How long an animated camera move takes. */
export const MOVE_DURATION_MS = 250;

export function prefersReducedMotion(): boolean {
  return matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Centres the view on `centre`: at once under reduced motion, else animated. */
export function moveTo(view: View, centre: readonly [number, number]): void {
  if (prefersReducedMotion()) view.setCenter([...centre]);
  else view.animate({ center: [...centre], duration: MOVE_DURATION_MS });
}

/** Fits the view to `extent` with `padding` CSS px on each side: at once under reduced motion, else animated. */
export function fitTo(view: View, extent: Extent, padding: number): void {
  view.fit(extent, {
    padding: [padding, padding, padding, padding],
    duration: prefersReducedMotion() ? 0 : MOVE_DURATION_MS,
  });
}
