import type OlMap from "ol/Map";
import { boundingExtent } from "ol/extent";
import { coveredPadding } from "../interiors/go-inside.ts";
import { prefersReducedMotion, MOVE_DURATION_MS } from "../map/motion.ts";

// docs/ui.md §6.13, Quest camera: the closest a quest fit or an objective focus zooms, in metres
// per CSS pixel.
export const QUEST_CLOSEST_RESOLUTION = 0.75;

// Fits the quest's places into the part of the map no panel covers, never closer than an
// objective focus.
export function fitQuest(map: OlMap, points: ReadonlyArray<readonly [number, number]>): void {
  const size = map.getSize();
  if (points.length === 0 || size === undefined) return;
  const [width = 0, height = 0] = size;
  const padding = coveredPadding(map, width, height);
  map.getView().fit(boundingExtent(points.map(([x, y]) => [x, y])), {
    padding: [...padding],
    minResolution: QUEST_CLOSEST_RESOLUTION,
    duration: prefersReducedMotion() ? 0 : MOVE_DURATION_MS,
  });
}
