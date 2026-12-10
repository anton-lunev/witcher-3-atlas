import type OlMap from "ol/Map";
import { prefersReducedMotion, MOVE_DURATION_MS } from "../map/motion.ts";
import { CLUSTER_FIT_PADDING } from "../map/selection.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION } from "./overlay.ts";
import { isBuilding, planExtent, type Plan } from "./plans.ts";

// Centres the plan and fits it, but never zooms out past the zoom that draws it, so a big cave such
// as the Novigrad sewers lands drawn with its middle in view (docs/ui.md, 6.17).
export function flyInside(map: OlMap, plan: Plan): void {
  const extent = planExtent(plan);
  const size = map.getSize();
  if (extent === undefined || size === undefined) return;
  const view = map.getView();
  const [width = 0, height = 0] = size;
  const fit = view.getResolutionForExtent(
    [...extent],
    [Math.max(1, width - 2 * CLUSTER_FIT_PADDING), Math.max(1, height - 2 * CLUSTER_FIT_PADDING)],
  );
  const limit = Math.min(fit, isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION);
  // The view's zoom levels, coarsest first: the coarsest one that still draws the plan.
  const resolution =
    view.getResolutions()?.find((level) => level <= limit) ?? view.getMinResolution();
  const center = [(extent[0] + extent[2]) / 2, (extent[1] + extent[3]) / 2];
  if (prefersReducedMotion()) {
    view.setCenter(center);
    view.setResolution(resolution);
  } else {
    view.animate({ center, resolution, duration: MOVE_DURATION_MS });
  }
}
