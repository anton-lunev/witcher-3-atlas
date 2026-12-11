import { type PlanePoint, RADIANS_PER_DEGREE, pointInPolygon } from "../../src/interiors/model.ts";
import { ROOFED, ROOF_GAIN, type RoofSampler, pictureShape, roofAgreement } from "./picture-fit.ts";
import type { Picture } from "./plan-levels.ts";

// The derivation of these numbers is in docs/data-sources.md, Interiors, Picture fit, Room fit.
/** Metres within which the fit to the trigger and the fit to the furniture must place the drawn floor. */
export const ROOM_TOLERANCE = 1.48;
/** Metres the fit must move the drawn floor by: a smaller move is the fits' own noise. */
export const MOVE_LIMIT = 0.69;
/** Overlap each fit must reach, with the triggers and with the furniture. */
export const MIN_TRIGGER_OVERLAP = 0.6;
export const MIN_FURNITURE_OVERLAP = 0.58;
/** Overlap the fit must gain over the stored placement, with the triggers and with the furniture. */
export const TRIGGER_GAIN = 0.14;
export const FURNITURE_GAIN = 0.12;
/** Natural log of the largest ratio of two scales that still draw one building at one scale. */
export const SCALE_TOLERANCE = 0.24;
/** Furniture meshes a floor needs for its furniture to count. */
export const MIN_FURNITURE = 4;
/** Scale factors on the placement as stored that the fit tries, and its coarse steps. */
const SCALE_LOW = 0.5;
const SCALE_HIGH = 2;
const SCALE_STEP = 0.05;
const SHIFT_STEP = 4;
/** Drawn samples a fit scores, thinned evenly from the picture's. */
const FIT_POINTS = 300;

/** One floor that draws the picture, as placed now, with its template's furniture. */
export interface RoomInstance {
  readonly floor: {
    readonly centre: PlanePoint;
    readonly yaw: number;
    readonly footprint: ReadonlyArray<PlanePoint>;
  };
  readonly metresPerPixel: number;
  /** World positions of the furniture meshes of the floor's template area. */
  readonly furniture: ReadonlyArray<PlanePoint>;
  readonly roofs?: RoofSampler;
}

/** A placement relative to the stored one: a factor on the scale and a shift in picture pixels. */
export interface RoomPlacement {
  readonly factor: number;
  /** Picture pixels, `a` right and `b` up in the picture. */
  readonly shift: { readonly a: number; readonly b: number };
}

export interface RoomFix extends RoomPlacement {
  /** Metres between the drawn floor as fitted to the trigger and as fitted to the furniture. */
  readonly disagreement: number;
  readonly roofBefore: number;
  readonly roofAfter: number;
}

/** Why a picture keeps its placement; `fitted` when it does not. */
export type RoomVerdict =
  | "fits"
  | "disagree"
  | "low-overlap"
  | "small-gain"
  | "no-roofs"
  | "roofs-worse"
  | "roofs-flat"
  | "building-refused"
  | "fitted";

const STORED: RoomPlacement = { factor: 1, shift: { a: 0, b: 0 } };

/** Where `placement` draws the instance's picture: the world point of its centre, its yaw and its scale. */
export function placeRoom(
  instance: {
    readonly floor: Pick<RoomInstance["floor"], "centre" | "yaw">;
    readonly metresPerPixel: number;
  },
  placement: RoomPlacement,
): { readonly centre: PlanePoint; readonly yaw: number; readonly metresPerPixel: number } {
  const { yaw } = instance.floor;
  const metresPerPixel = instance.metresPerPixel * placement.factor;
  const cos = Math.cos(yaw * RADIANS_PER_DEGREE) * metresPerPixel;
  const sin = Math.sin(yaw * RADIANS_PER_DEGREE) * metresPerPixel;
  const { a, b } = placement.shift;
  return {
    centre: {
      x: instance.floor.centre.x + a * cos - b * sin,
      y: instance.floor.centre.y + a * sin + b * cos,
    },
    yaw,
    metresPerPixel,
  };
}

function convexHull(points: ReadonlyArray<PlanePoint>): ReadonlyArray<PlanePoint> {
  const sorted = points.toSorted((p, q) => p.x - q.x || p.y - q.y);
  const cross = (o: PlanePoint, p: PlanePoint, q: PlanePoint) =>
    (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x);
  const half = (ordered: ReadonlyArray<PlanePoint>) => {
    const chain: Array<PlanePoint> = [];
    for (const point of ordered) {
      while (chain.length >= 2 && cross(chain.at(-2)!, chain.at(-1)!, point) <= 0) chain.pop();
      chain.push(point);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.toReversed())];
}

function polygonArea(polygon: ReadonlyArray<PlanePoint>): number {
  let twice = 0;
  for (const [at, p] of polygon.entries()) {
    const q = polygon[(at + 1) % polygon.length] ?? p;
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice) / 2;
}

/** A reference in the floor's own frame: the polygon a placement is scored against. */
interface Reference {
  readonly polygon: ReadonlyArray<PlanePoint>;
  readonly area: number;
  readonly metresPerPixel: number;
}

const toFrame = (instance: RoomInstance) => {
  const { centre, yaw } = instance.floor;
  const cos = Math.cos(yaw * RADIANS_PER_DEGREE);
  const sin = Math.sin(yaw * RADIANS_PER_DEGREE);
  return ({ x, y }: PlanePoint): PlanePoint => {
    const dx = x - centre.x;
    const dy = y - centre.y;
    return { x: dx * cos + dy * sin, y: -dx * sin + dy * cos };
  };
};

const reference = (polygon: ReadonlyArray<PlanePoint>, metresPerPixel: number): Reference => ({
  polygon,
  area: polygonArea(polygon),
  metresPerPixel,
});

/** Instances that differ only in where they stand count once each, weighted by how many share the shape. */
function distinctReferences(
  instances: ReadonlyArray<RoomInstance>,
  of: (instance: RoomInstance) => ReadonlyArray<PlanePoint>,
): ReadonlyArray<{ readonly reference: Reference; readonly weight: number }> {
  const groups = new Map<string, { reference: Reference; weight: number }>();
  for (const instance of instances) {
    const local = of(instance).map(toFrame(instance));
    const key = JSON.stringify([
      instance.metresPerPixel,
      local.map(({ x, y }) => [Math.round(x * 100), Math.round(y * 100)]),
    ]);
    const group = groups.get(key);
    if (group === undefined) {
      groups.set(key, { reference: reference(local, instance.metresPerPixel), weight: 1 });
    } else {
      group.weight += 1;
    }
  }
  return [...groups.values()];
}

type References = ReadonlyArray<{ readonly reference: Reference; readonly weight: number }>;
type Samples = ReadonlyArray<{ readonly a: number; readonly b: number }>;

/** The pooled overlap of the drawn samples with `references` under a placement. */
function overlapScorer(samples: Samples, drawnPerPoint: number, references: References) {
  const total = references.reduce((sum, { weight }) => sum + weight, 0);
  return (factor: number, sa: number, sb: number): number => {
    let sum = 0;
    for (const {
      reference: { polygon, area, metresPerPixel },
      weight,
    } of references) {
      const scale = metresPerPixel * factor;
      let inside = 0;
      for (const { a, b } of samples) {
        if (pointInPolygon(polygon, { x: (a + sa) * scale, y: (b + sb) * scale })) inside += 1;
      }
      const cell = drawnPerPoint * scale * scale;
      const overlap = inside * cell;
      sum += (weight * overlap) / (samples.length * cell + area - overlap);
    }
    return sum / total;
  };
}

/**
 * The placement under which `score` is best: a coarse grid of scales and shifts, refined twice
 * around its best.
 */
function fitTo(
  score: (factor: number, sa: number, sb: number) => number,
  reach: number,
): RoomPlacement & { readonly overlap: number } {
  let best = { factor: 1, sa: 0, sb: 0, overlap: score(1, 0, 0) };
  const search = (factors: ReadonlyArray<number>, shifts: ReadonlyArray<number>) => {
    const { factor: f0, sa: a0, sb: b0 } = best;
    for (const df of factors) {
      for (const da of shifts) {
        for (const db of shifts) {
          const overlap = score(f0 + df, a0 + da, b0 + db);
          if (overlap > best.overlap) best = { factor: f0 + df, sa: a0 + da, sb: b0 + db, overlap };
        }
      }
    }
  };
  const steps = (step: number, count: number) =>
    Array.from({ length: 2 * count + 1 }, (_, at) => (at - count) * step);
  const middle = (SCALE_LOW + SCALE_HIGH) / 2;
  search(
    steps(SCALE_STEP, Math.round((SCALE_HIGH - middle) / SCALE_STEP)).map((df) => df + middle - 1),
    steps(SHIFT_STEP, Math.ceil(reach / SHIFT_STEP)),
  );
  search(steps(SCALE_STEP / 5, 5), steps(1, SHIFT_STEP));
  search(steps(SCALE_STEP / 10, 5), steps(0.5, 2));
  return {
    factor: Math.round(best.factor * 1000) / 1000,
    shift: { a: best.sa, b: best.sb },
    overlap: best.overlap,
  };
}

/** Mean metres between where two placements put the drawn samples, over the instances. */
function displacement(
  points: ReadonlyArray<{ readonly a: number; readonly b: number }>,
  instances: ReadonlyArray<RoomInstance>,
  p: RoomPlacement,
  q: RoomPlacement,
): number {
  let sum = 0;
  for (const instance of instances) {
    const at = (placement: RoomPlacement) => {
      const placed = placeRoom(instance, placement);
      const cos = Math.cos(placed.yaw * RADIANS_PER_DEGREE) * placed.metresPerPixel;
      const sin = Math.sin(placed.yaw * RADIANS_PER_DEGREE) * placed.metresPerPixel;
      return ({ a, b }: { readonly a: number; readonly b: number }) => ({
        x: placed.centre.x + a * cos - b * sin,
        y: placed.centre.y + a * sin + b * cos,
      });
    };
    const first = at(p);
    const second = at(q);
    for (const point of points) {
      const one = first(point);
      const other = second(point);
      sum += Math.hypot(one.x - other.x, one.y - other.y);
    }
  }
  return sum / Math.max(1, points.length * instances.length);
}

/** What `fitRoom` decides by: the two fits, the overlaps as stored and how far the fits lie apart and from the stored placement. */
export interface RoomFits {
  readonly trigger: RoomPlacement & { readonly overlap: number };
  readonly furniture: RoomPlacement & { readonly overlap: number };
  /** Overlaps of the stored placement with the triggers and with the furniture. */
  readonly storedTrigger: number;
  readonly storedFurniture: number;
  /** Overlap of the fit to the trigger with the furniture. */
  readonly triggerOnFurniture: number;
  /** Metres between the drawn floor as the two fits place it. */
  readonly disagreement: number;
  /** Metres from the stored placement to the fit to the trigger. */
  readonly moved: number;
}

/** The two fits of a picture over its floors with furniture; `undefined` when none has any. */
export function roomFits(
  picture: Picture,
  instances: ReadonlyArray<RoomInstance>,
): RoomFits | undefined {
  const shape = pictureShape(picture);
  const furnished = instances.filter(({ furniture }) => furniture.length >= MIN_FURNITURE);
  if (furnished.length === 0 || shape.points.length < 4) return undefined;
  const every = Math.max(1, Math.ceil(shape.points.length / FIT_POINTS));
  const points = shape.points.filter((_, at) => at % every === 0);
  const drawnPerPoint = (shape.points.length / points.length) * shape.step * shape.step;
  const reach = Math.max(picture.width, picture.height) / 2;
  const onTrigger = overlapScorer(
    points,
    drawnPerPoint,
    distinctReferences(furnished, ({ floor }) => floor.footprint),
  );
  const onFurniture = overlapScorer(
    points,
    drawnPerPoint,
    distinctReferences(furnished, ({ furniture }) => convexHull(furniture)),
  );
  const trigger = fitTo(onTrigger, reach);
  const furniture = fitTo(onFurniture, reach);
  return {
    trigger,
    furniture,
    storedTrigger: onTrigger(1, 0, 0),
    storedFurniture: onFurniture(1, 0, 0),
    triggerOnFurniture: onFurniture(trigger.factor, trigger.shift.a, trigger.shift.b),
    disagreement: displacement(points, furnished, trigger, furniture),
    moved: displacement(points, furnished, STORED, trigger),
  };
}

/**
 * The placement of a picture drawn off its building, from two references the game gives its floors
 * independently: the trigger outline and the convex hull of the template's furniture. Each is fitted
 * on its own over a free scale and a shift in picture pixels; the turn stays the game's, which
 * neither reference tells apart on a near-square room. The fit to the trigger is kept when the two
 * fits agree within `ROOM_TOLERANCE`, it moves the drawn floor by more than `MOVE_LIMIT`, both fits
 * reach `MIN_TRIGGER_OVERLAP` and `MIN_FURNITURE_OVERLAP`, it gains `TRIGGER_GAIN` and
 * `FURNITURE_GAIN` over the stored placement, and the roofs agree more by `ROOF_GAIN`. A
 * disagreement counts against a stored placement that is itself under either overlap.
 */
export function fitRoom(
  picture: Picture,
  instances: ReadonlyArray<RoomInstance>,
): { readonly verdict: RoomVerdict; readonly fix?: RoomFix } {
  const fits = roomFits(picture, instances);
  if (fits === undefined) return { verdict: "fits" };
  const { trigger, furniture, disagreement, moved } = fits;
  const storedOff =
    fits.storedTrigger < MIN_TRIGGER_OVERLAP || fits.storedFurniture < MIN_FURNITURE_OVERLAP;
  if (disagreement > ROOM_TOLERANCE) return { verdict: storedOff ? "disagree" : "fits" };
  if (moved <= MOVE_LIMIT) return { verdict: "fits" };
  if (trigger.overlap < MIN_TRIGGER_OVERLAP || furniture.overlap < MIN_FURNITURE_OVERLAP) {
    return { verdict: "low-overlap" };
  }
  if (
    trigger.overlap - fits.storedTrigger < TRIGGER_GAIN ||
    fits.triggerOnFurniture - fits.storedFurniture < FURNITURE_GAIN
  ) {
    return { verdict: "small-gain" };
  }
  const furnished = instances.filter((instance) => instance.furniture.length >= MIN_FURNITURE);
  const shape = pictureShape(picture);
  const checks = furnished.flatMap((instance) => {
    if (instance.roofs === undefined) return [];
    const before = roofAgreement(shape, placeRoom(instance, STORED), instance.roofs);
    const after = roofAgreement(shape, placeRoom(instance, trigger), instance.roofs);
    if (before === undefined || after === undefined) return [];
    return Math.max(before.roofed, after.roofed) >= ROOFED
      ? [{ before: before.score, after: after.score }]
      : [];
  });
  if (checks.length === 0) return { verdict: "no-roofs" };
  const roofBefore = checks.reduce((sum, check) => sum + check.before, 0) / checks.length;
  const roofAfter = checks.reduce((sum, check) => sum + check.after, 0) / checks.length;
  if (roofAfter < roofBefore) return { verdict: "roofs-worse" };
  if (roofAfter - roofBefore < ROOF_GAIN) return { verdict: "roofs-flat" };
  const { factor, shift } = trigger;
  return { verdict: "fitted", fix: { factor, shift, disagreement, roofBefore, roofAfter } };
}

/** Whether two scale factors draw a floor at one scale, within `SCALE_TOLERANCE`. */
export const sameScale = (p: number, q: number): boolean =>
  Math.abs(Math.log(p / q)) <= SCALE_TOLERANCE;
