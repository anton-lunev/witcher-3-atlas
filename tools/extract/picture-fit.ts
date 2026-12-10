import {
  type MappedFloor,
  type PlanePoint,
  RADIANS_PER_DEGREE,
  pointInPolygon,
} from "../../src/interiors/model.ts";
import type { Picture } from "./plan-levels.ts";

// The derivation of these numbers is in docs/data-sources.md, Interiors, Picture fit.
/** Grid cells along a picture's longer edge on which its drawn area is sampled. */
export const FIT_SAMPLES = 60;
/** Alpha from which a picture pixel counts as drawn. */
export const FIT_ALPHA = 128;
/** Share of a picture's edge weight that lies on one square grid for its walls to count as turned. */
export const WALL_STRENGTH = 0.4;
/** Degrees under which a wall angle is the square grid itself. */
export const WALL_SLACK = 1;
/** Overlap a correction must gain over the placement as stored, and reach. */
export const MIN_GAIN = 0.1;
export const MIN_OVERLAP = 0.6;
/** Overlaps this close to the best count as a tie, broken towards the smaller change. */
export const TIE = 0.02;

/** A picture's drawn pixels, as offsets from its centre in pixels: `a` right, `b` up. */
export interface DrawnSamples {
  readonly points: ReadonlyArray<{ readonly a: number; readonly b: number }>;
  /** Pixels per sample cell edge. */
  readonly step: number;
}

/** Sobel magnitude of the alpha under which an edge does not count. */
const EDGE_MAGNITUDE = 100;

export function drawnSamples(picture: Picture): DrawnSamples {
  const { width, height } = picture;
  const step = Math.max(1, Math.floor(Math.max(width, height) / FIT_SAMPLES));
  const points: Array<{ a: number; b: number }> = [];
  for (let v = 0; v < height; v += step) {
    for (let u = 0; u < width; u += step) {
      if (alphaAt(picture, u, v) >= FIT_ALPHA) {
        points.push({ a: u + step / 2 - width / 2, b: -(v + step / 2 - height / 2) });
      }
    }
  }
  return { points, step };
}

function alphaAt(picture: Picture, u: number, v: number): number {
  if (u < 0 || v < 0 || u >= picture.width || v >= picture.height) return 0;
  const at = v * picture.width + u;
  return (picture.alphaOnly === true ? picture.rgba[at] : picture.rgba[at * 4 + 3]) ?? 0;
}

/**
 * The angle, in degrees counter-clockwise within (-45, 45], of the square grid the picture's
 * outline edges lie on, and the share of edge weight on it: a building drawn turned inside its
 * picture has strong walls off the picture's axes.
 */
export function wallAngle(picture: Picture): { readonly angle: number; readonly strength: number } {
  let x = 0;
  let y = 0;
  let total = 0;
  const at = (u: number, v: number) => alphaAt(picture, u, v);
  for (let v = 0; v < picture.height; v += 1) {
    for (let u = 0; u < picture.width; u += 1) {
      const gu =
        at(u + 1, v - 1) +
        2 * at(u + 1, v) +
        at(u + 1, v + 1) -
        at(u - 1, v - 1) -
        2 * at(u - 1, v) -
        at(u - 1, v + 1);
      const gv =
        at(u - 1, v + 1) +
        2 * at(u, v + 1) +
        at(u + 1, v + 1) -
        at(u - 1, v - 1) -
        2 * at(u, v - 1) -
        at(u + 1, v - 1);
      const magnitude = Math.hypot(gu, gv);
      if (magnitude < EDGE_MAGNITUDE) continue;
      // Four times the angle folds the four sides of a square onto one direction.
      const quad = 4 * Math.atan2(gv, gu);
      x += magnitude * Math.cos(quad);
      y += magnitude * Math.sin(quad);
      total += magnitude;
    }
  }
  if (total === 0) return { angle: 0, strength: 0 };
  // Picture rows run down, so the angle in the world's frame is the negative.
  const angle = -Math.atan2(y, x) / 4 / RADIANS_PER_DEGREE;
  return { angle: angle === -45 ? 45 : angle + 0, strength: Math.hypot(x, y) / total };
}

function polygonArea(polygon: ReadonlyArray<PlanePoint>): number {
  let twice = 0;
  for (const [at, p] of polygon.entries()) {
    const q = polygon[(at + 1) % polygon.length] ?? p;
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice) / 2;
}

/** Intersection over union of the drawn area, placed at `floor` turned by `turn` degrees more at `metresPerPixel`, and the floor's footprint. */
export function overlapOf(
  samples: DrawnSamples,
  floor: Pick<MappedFloor, "centre" | "yaw" | "footprint">,
  turn: number,
  metresPerPixel: number,
): number {
  const yaw = (floor.yaw + turn) * RADIANS_PER_DEGREE;
  const cos = Math.cos(yaw) * metresPerPixel;
  const sin = Math.sin(yaw) * metresPerPixel;
  let inside = 0;
  for (const { a, b } of samples.points) {
    const point = { x: floor.centre.x + a * cos - b * sin, y: floor.centre.y + a * sin + b * cos };
    if (pointInPolygon(floor.footprint, point)) inside += 1;
  }
  const cell = (samples.step * metresPerPixel) ** 2;
  const drawn = samples.points.length * cell;
  const union = drawn + polygonArea(floor.footprint) - inside * cell;
  return union <= 0 ? 0 : (inside * cell) / union;
}

/** Roof share of the minimap at a world point, 0 to 1; `undefined` where no tile is drawn. */
export type RoofSampler = (point: PlanePoint) => number | undefined;

/** Metres outside the drawn walls at which the ring is sampled: past a roof's eaves. */
export const RING_METRES = 0.6;
/** Points of the drawn area and of its outline at which roofs and other floors are read. */
const PROBES = 400;
/** Roof share under the drawn floor from which the roofs can tell the building from the ground. */
export const ROOFED = 0.5;
/** Share of sampled points that must fall on a drawn tile for the roofs to count. */
const KNOWN = 0.9;
/** Metres the drawn floor must span on its short side, under one placement or the other, for the
 * roofs to judge it: 22 pixels of the finest minimap. */
export const MEASURABLE_METRES = 8;
/** Lead in registration with the floors around it that decides a turn the outline cannot. */
export const REGISTRATION_LEAD = 0.05;

/** A picture's drawn samples, and its outline points with their outward normals, in the same frame. */
export interface PictureShape extends DrawnSamples {
  readonly outline: ReadonlyArray<{
    readonly a: number;
    readonly b: number;
    readonly na: number;
    readonly nb: number;
  }>;
}

const thinned = <A>(points: ReadonlyArray<A>, most: number): ReadonlyArray<A> => {
  const step = Math.max(1, Math.ceil(points.length / most));
  return points.filter((_, at) => at % step === 0);
};

export function pictureShape(picture: Picture): PictureShape {
  const { width, height } = picture;
  const drawn = (u: number, v: number) => alphaAt(picture, u, v) >= FIT_ALPHA;
  const outline: Array<{ a: number; b: number; na: number; nb: number }> = [];
  for (let v = 0; v < height; v += 1) {
    for (let u = 0; u < width; u += 1) {
      if (!drawn(u, v)) continue;
      if (drawn(u - 1, v) && drawn(u + 1, v) && drawn(u, v - 1) && drawn(u, v + 1)) continue;
      const at = (x: number, y: number) => alphaAt(picture, x, y);
      const gu =
        at(u + 1, v - 1) +
        2 * at(u + 1, v) +
        at(u + 1, v + 1) -
        at(u - 1, v - 1) -
        2 * at(u - 1, v) -
        at(u - 1, v + 1);
      const gv =
        at(u - 1, v + 1) +
        2 * at(u, v + 1) +
        at(u + 1, v + 1) -
        at(u - 1, v - 1) -
        2 * at(u, v - 1) -
        at(u + 1, v - 1);
      const length = Math.hypot(gu, gv);
      if (length === 0) continue;
      // The alpha grows inwards; picture rows run down.
      outline.push({
        a: u + 0.5 - width / 2,
        b: -(v + 0.5 - height / 2),
        na: -gu / length,
        nb: gv / length,
      });
    }
  }
  return { ...drawnSamples(picture), outline: thinned(outline, PROBES) };
}

interface Placement {
  readonly centre: PlanePoint;
  readonly yaw: number;
  readonly metresPerPixel: number;
}

const placer = ({ centre, yaw, metresPerPixel }: Placement) => {
  const cos = Math.cos(yaw * RADIANS_PER_DEGREE);
  const sin = Math.sin(yaw * RADIANS_PER_DEGREE);
  return {
    point: (a: number, b: number) => ({
      x: centre.x + (a * cos - b * sin) * metresPerPixel,
      y: centre.y + (a * sin + b * cos) * metresPerPixel,
    }),
    direction: (a: number, b: number) => ({ x: a * cos - b * sin, y: a * sin + b * cos }),
  };
};

/**
 * How well the roofs agree with a placement: the roof share under the drawn floor less the roof
 * share on a ring `RING_METRES` outside its walls, and the share under the floor alone. A floor too
 * small leaves roof on the ring; one too large or off covers ground. `undefined` off the tiles.
 */
export function roofAgreement(
  shape: PictureShape,
  placement: Placement,
  roofs: RoofSampler,
): { readonly score: number; readonly roofed: number } | undefined {
  const place = placer(placement);
  let known = 0;
  let total = 0;
  const read = (point: PlanePoint) => {
    total += 1;
    const value = roofs(point);
    if (value === undefined) return 0;
    known += 1;
    return value;
  };
  const inside = thinned(shape.points, PROBES);
  let roofed = 0;
  for (const { a, b } of inside) roofed += read(place.point(a, b));
  let ring = 0;
  for (const { a, b, na, nb } of shape.outline) {
    const at = place.point(a, b);
    const normal = place.direction(na, nb);
    ring += read({ x: at.x + normal.x * RING_METRES, y: at.y + normal.y * RING_METRES });
  }
  if (total === 0 || known / total < KNOWN) return undefined;
  const under = roofed / Math.max(1, inside.length);
  return { score: under - ring / Math.max(1, shape.outline.length), roofed: under };
}

/** Share of the drawn samples of `shape` at `placement` that land on the drawn floor of `other`. */
export function registration(
  shape: PictureShape,
  placement: Placement,
  other: { readonly placement: Placement; readonly picture: Picture },
): number {
  const place = placer(placement);
  const { centre, yaw, metresPerPixel } = other.placement;
  const cos = Math.cos(yaw * RADIANS_PER_DEGREE);
  const sin = Math.sin(yaw * RADIANS_PER_DEGREE);
  const inside = thinned(shape.points, PROBES);
  let hits = 0;
  for (const { a, b } of inside) {
    const point = place.point(a, b);
    const dx = point.x - centre.x;
    const dy = point.y - centre.y;
    const u = other.picture.width / 2 + (dx * cos + dy * sin) / metresPerPixel;
    const v = other.picture.height / 2 - (-dx * sin + dy * cos) / metresPerPixel;
    if (alphaAt(other.picture, Math.floor(u), Math.floor(v)) >= FIT_ALPHA) hits += 1;
  }
  return hits / Math.max(1, inside.length);
}

/** One floor that draws the picture: its placement facts, its region's scale and what can check it. */
export interface PictureInstance {
  readonly floor: Pick<MappedFloor, "centre" | "yaw" | "footprint">;
  /** Metres per pixel its region draws interior pictures at. */
  readonly scale: number;
  /** The region's minimap roofs, when it has a minimap. */
  readonly roofs?: RoofSampler;
  /** The other floors of its building with their pictures, as placed. */
  readonly siblings: ReadonlyArray<{ readonly placement: Placement; readonly picture: Picture }>;
}

/** A correction of a picture: a turn added to the yaw, and the scale it was drawn at, in every region. */
export interface PictureFix {
  readonly turn: number;
  /** `undefined` keeps each region's own scale. */
  readonly metresPerPixel: number | undefined;
  /** Mean overlap with the trigger outlines as stored and corrected. */
  readonly before: number;
  readonly after: number;
  /** Mean roof agreement as stored and corrected, over the instances whose roofs can tell. */
  readonly roofBefore: number;
  readonly roofAfter: number;
}

/** Why a picture keeps its placement; `fitted` when it does not. */
export type FitVerdict =
  | "fits"
  | "small-gain"
  | "no-roofs"
  | "roofs-worse"
  | "building-refused"
  | "fitted";

// Pixels the drawn area spans on its shorter picture axis.
const shortSide = ({ points, step }: DrawnSamples): number => {
  const as = points.map(({ a }) => a);
  const bs = points.map(({ b }) => b);
  return Math.min(Math.max(...as) - Math.min(...as), Math.max(...bs) - Math.min(...bs)) + step;
};

const normalTurn = (turn: number): number => {
  const folded = (((turn % 360) + 540) % 360) - 180;
  return Math.round(folded * 100) / 100 + 0;
};

interface Candidate {
  readonly turn: number;
  readonly metresPerPixel: number | undefined;
  readonly overlap: number;
}

/**
 * The correction that lays one picture over the trigger outlines of all its instances, in every
 * region: another scale from `scales`, a quarter turn or a turn to its own walls' grid. A turn the
 * outlines cannot decide goes to the one that registers best with the building's other floors, or
 * none. A correction must gain `MIN_GAIN` of overlap, reach `MIN_OVERLAP`, and the roofs, which the
 * choice does not use, must not agree less with it on the floors large enough for them to judge.
 */
export function fitPicture(
  picture: Picture,
  instances: ReadonlyArray<PictureInstance>,
  scales: ReadonlyArray<number>,
): { readonly verdict: FitVerdict; readonly fix?: PictureFix } {
  const shape = pictureShape(picture);
  if (instances.length === 0 || shape.points.length < 4) return { verdict: "fits" };
  const across = shortSide(shape);
  const placementOf = (instance: PictureInstance, candidate: Omit<Candidate, "overlap">) => ({
    centre: instance.floor.centre,
    yaw: instance.floor.yaw + candidate.turn,
    metresPerPixel: candidate.metresPerPixel ?? instance.scale,
  });
  const overlap = (turn: number, metresPerPixel: number | undefined) =>
    instances.reduce(
      (sum, instance) =>
        sum + overlapOf(shape, instance.floor, turn, metresPerPixel ?? instance.scale),
      0,
    ) / instances.length;
  const turns = new Set([0, 90, -90, 180]);
  const walls = wallAngle(picture);
  if (walls.strength >= WALL_STRENGTH && Math.abs(walls.angle) >= WALL_SLACK) {
    for (const quarter of [0, 90, -90, 180]) turns.add(normalTurn(quarter - walls.angle));
  }
  const sizes = [undefined, ...new Set(scales)];
  const candidates: ReadonlyArray<Candidate> = [...turns].flatMap((turn) =>
    sizes.map((metresPerPixel) => ({
      turn,
      metresPerPixel,
      overlap: overlap(turn, metresPerPixel),
    })),
  );
  const stored = candidates[0] ?? { turn: 0, metresPerPixel: undefined, overlap: 0 };
  const best = Math.max(...candidates.map((candidate) => candidate.overlap));
  const ties = candidates.filter((candidate) => candidate.overlap >= best - TIE);
  // The smallest change among the ties: each region's own scale first, then the smallest turn.
  const bySmallest = (p: Candidate, q: Candidate) =>
    Number(p.metresPerPixel !== undefined) - Number(q.metresPerPixel !== undefined) ||
    Math.abs(p.turn) - Math.abs(q.turn) ||
    q.overlap - p.overlap;
  // A half turn apart is the same fit of a symmetric outline, and the smaller turn stands for both.
  const tiedTurns = [...new Set(ties.map((candidate) => candidate.turn))];
  const perTurn = tiedTurns
    .filter(
      (turn) =>
        !tiedTurns.some(
          (other) => Math.abs(normalTurn(other - turn)) === 180 && Math.abs(other) < Math.abs(turn),
        ),
    )
    .map((turn) => ties.filter((candidate) => candidate.turn === turn).toSorted(bySmallest)[0]!);
  let chosen = perTurn.toSorted(bySmallest)[0] ?? stored;
  if (perTurn.length > 1) {
    const registered = perTurn
      .map((candidate) => {
        const scores = instances.flatMap((instance) =>
          instance.siblings.map((sibling) =>
            registration(shape, placementOf(instance, candidate), sibling),
          ),
        );
        const mean = scores.reduce((sum, score) => sum + score, 0) / Math.max(1, scores.length);
        return { candidate, mean, measured: scores.length > 0 };
      })
      .toSorted((p, q) => q.mean - p.mean);
    const [first, second] = registered;
    if (first?.measured === true && first.mean - (second?.mean ?? 0) >= REGISTRATION_LEAD) {
      chosen = first.candidate;
    } else {
      // Still ambiguous: no turn, at the best scale for no turn.
      chosen =
        candidates
          .filter((candidate) => candidate.turn === 0)
          .toSorted((p, q) => q.overlap - p.overlap)[0] ?? stored;
    }
  }
  if (chosen.turn === 0 && chosen.metresPerPixel === undefined) return { verdict: "fits" };
  if (chosen.overlap - stored.overlap < MIN_GAIN || chosen.overlap < MIN_OVERLAP) {
    return { verdict: "small-gain" };
  }
  const checks = instances.flatMap((instance) => {
    if (instance.roofs === undefined) return [];
    const largest = Math.max(
      placementOf(instance, stored).metresPerPixel,
      placementOf(instance, chosen).metresPerPixel,
    );
    if (across * largest < MEASURABLE_METRES) return [];
    const before = roofAgreement(shape, placementOf(instance, stored), instance.roofs);
    const after = roofAgreement(shape, placementOf(instance, chosen), instance.roofs);
    if (before === undefined || after === undefined) return [];
    return Math.max(before.roofed, after.roofed) >= ROOFED
      ? [{ before: before.score, after: after.score }]
      : [];
  });
  if (checks.length === 0) return { verdict: "no-roofs" };
  const roofBefore = checks.reduce((sum, check) => sum + check.before, 0) / checks.length;
  const roofAfter = checks.reduce((sum, check) => sum + check.after, 0) / checks.length;
  if (roofAfter < roofBefore) return { verdict: "roofs-worse" };
  return {
    verdict: "fitted",
    fix: {
      turn: chosen.turn,
      metresPerPixel: chosen.metresPerPixel,
      before: stored.overlap,
      after: chosen.overlap,
      roofBefore,
      roofAfter,
    },
  };
}
