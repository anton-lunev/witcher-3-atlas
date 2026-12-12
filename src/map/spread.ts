import type { Coordinate } from "ol/coordinate";
import { boundingExtent } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import type BaseLayer from "ol/layer/Base";
import VectorLayer from "ol/layer/Vector";
import type OlMap from "ol/Map";
import type { Pixel } from "ol/pixel";
import { clusterFeatures, pinInkBox, spreadable } from "./features.ts";
import type { RestingBox } from "./symbols.ts";

// docs/ui.md section 7.2: the room between spread pins' inks, and round the spread that keeps it
// open, in CSS px.
export const SPREAD_GAP = 6;
export const SPREAD_SLACK = 16;
// docs/ui.md section 7.2: up to this many pins stand on one ring, more on a spiral; a pile is
// followed no further than this many pins.
const RING_MOST = 8;
const SPREAD_MOST = 24;

const pixelOf = (map: OlMap, cluster: FeatureLike): Pixel | undefined => {
  const geometry = cluster.getGeometry();
  return geometry instanceof Point
    ? map.getPixelFromCoordinate(geometry.getCoordinates())
    : undefined;
};

const moved = ([left, top, right, bottom]: RestingBox, [x = 0, y = 0]: Pixel): RestingBox => [
  left + x,
  top + y,
  right + x,
  bottom + y,
];

const meets = (one: RestingBox, other: RestingBox): boolean =>
  one[0] < other[2] && other[0] < one[2] && one[1] < other[3] && other[1] < one[3];

// The single pins whose drawn icons meet `start`'s, directly or through one another, `start`
// first; only its neighbourhood is searched, and only when asked.
export function overlapping(
  map: OlMap,
  layer: BaseLayer,
  start: FeatureLike,
): ReadonlyArray<FeatureLike> {
  const source = layer instanceof VectorLayer ? layer.getSource() : null;
  if (source === null || !spreadable(layer)) return [];
  const single = (cluster: FeatureLike) => clusterFeatures(cluster).length === 1;
  const startAt = pixelOf(map, start);
  if (startAt === undefined || !single(start)) return [];
  const found = new Map<FeatureLike, RestingBox>([
    [start, moved(pinInkBox(layer, start), startAt)],
  ]);
  const queue = [start];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    const box = found.get(next);
    if (box === undefined) continue;
    // Any pin whose box meets this one has its anchor within this box widened by a box's size.
    const [left, top, right, bottom] = box;
    const wide = Math.max(right - left, bottom - top);
    const corners = [
      [left - wide, top - wide],
      [right + wide, top - wide],
      [left - wide, bottom + wide],
      [right + wide, bottom + wide],
    ].map((corner) => map.getCoordinateFromPixel(corner));
    for (const near of source.getFeaturesInExtent(boundingExtent(corners))) {
      if (found.has(near) || !single(near)) continue;
      const at = pixelOf(map, near);
      if (at === undefined) continue;
      const nearBox = moved(pinInkBox(layer, near), at);
      if (!meets(box, nearBox)) continue;
      found.set(near, nearBox);
      if (found.size >= SPREAD_MOST) return [...found.keys()];
      queue.push(near);
    }
  }
  return [...found.keys()];
}

export interface SpreadPlan {
  // Each pin's spot, in the order given.
  readonly spots: ReadonlyArray<Coordinate>;
  readonly centre: Coordinate;
  // From the centre, in CSS px: the spread stays open while the pointer is this close.
  readonly reach: number;
}

// Offsets round the middle, `spacing` apart: a ring for a few pins, a spiral for more.
function offsets(count: number, spacing: number, first: number): Array<readonly [number, number]> {
  if (count <= RING_MOST) {
    const radius = Math.max(spacing, spacing / (2 * Math.sin(Math.PI / count)));
    return Array.from({ length: count }, (_, index) => {
      const angle = first + (2 * Math.PI * index) / count;
      return [radius * Math.cos(angle), radius * Math.sin(angle)];
    });
  }
  // An Archimedean spiral whose turns lie `spacing` apart, stepped `spacing` along its arc.
  const result: Array<readonly [number, number]> = [];
  let angle = first;
  let radius = spacing;
  for (let index = 0; index < count; index++) {
    result.push([radius * Math.cos(angle), radius * Math.sin(angle)]);
    angle += spacing / radius;
    radius = spacing + (spacing * (angle - first)) / (2 * Math.PI);
  }
  return result;
}

// Computed once, for the zoom it opens at, in screen px: nothing moves again while it stays open.
// Pins keep their order round the middle, so leader lines do not cross where they need not.
export function planSpread(
  map: OlMap,
  layer: BaseLayer,
  clusters: ReadonlyArray<FeatureLike>,
): SpreadPlan | undefined {
  const pixels = clusters.map((cluster) => pixelOf(map, cluster));
  if (clusters.length < 2 || pixels.some((pixel) => pixel === undefined)) return undefined;
  const points = pixels.map(([x = 0, y = 0] = []) => [x, y] as const);
  const centreX = points.reduce((sum, [x]) => sum + x, 0) / points.length;
  const centreY = points.reduce((sum, [, y]) => sum + y, 0) / points.length;
  const boxes = clusters.map((cluster) => pinInkBox(layer, cluster));
  const size = Math.max(
    ...boxes.map(([left, top, right, bottom]) => Math.max(right - left, bottom - top)),
  );
  const spacing = size + SPREAD_GAP;
  // Pins at one spot go round from the top in their drawing order; others keep their bearings.
  const apart = points.some(([x, y]) => Math.hypot(x - centreX, y - centreY) >= 1);
  const bearings = points.map(([x, y], index) =>
    apart ? Math.atan2(y - centreY, x - centreX) : index,
  );
  const order = clusters.map((_, index) => index).toSorted((a, b) => bearings[a]! - bearings[b]!);
  const first = apart ? bearings[order[0]!]! : -Math.PI / 2;
  const ring = offsets(clusters.length, spacing, first);
  const spots: Array<Coordinate> = Array.from({ length: clusters.length });
  let reach = 0;
  order.forEach((at, slot) => {
    const [dx = 0, dy = 0] = ring[slot] ?? [];
    spots[at] = map.getCoordinateFromPixel([centreX + dx, centreY + dy]);
    const [left, top, right, bottom] = boxes[at] ?? [0, 0, 0, 0];
    const corner = Math.max(
      Math.hypot(dx + left, dy + top),
      Math.hypot(dx + right, dy + top),
      Math.hypot(dx + left, dy + bottom),
      Math.hypot(dx + right, dy + bottom),
    );
    reach = Math.max(reach, corner);
  });
  return {
    spots,
    centre: map.getCoordinateFromPixel([centreX, centreY]),
    reach: reach + SPREAD_SLACK,
  };
}
