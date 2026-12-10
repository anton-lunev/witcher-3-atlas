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
/** Instances of a picture, in floor ID order, that its fit is measured on. */
export const FIT_INSTANCES = 12;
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
        points.push({ a: u + 0.5 - width / 2, b: -(v + 0.5 - height / 2) });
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

/** A correction of a picture's placement: a turn in degrees added to the yaw and the scale it is drawn at. */
export interface PictureFix {
  readonly turn: number;
  readonly metresPerPixel: number;
  /** Mean overlap with the footprints as stored, and after the correction. */
  readonly before: number;
  readonly after: number;
}

const normalTurn = (turn: number): number => {
  const folded = (((turn % 360) + 540) % 360) - 180;
  return Math.round(folded * 100) / 100 + 0;
};

/**
 * The correction that best lays one picture over the footprints of `floors`, all drawing it at
 * the same scale: the picture drawn at another region's scale, given as `scales`, turned by a
 * quarter turn, or turned to its own walls' grid. `undefined` when no correction gains
 * `MIN_GAIN` of overlap and reaches `MIN_OVERLAP`.
 */
export function fitPicture(
  picture: Picture,
  floors: ReadonlyArray<Pick<MappedFloor, "centre" | "yaw" | "footprint" | "metresPerPixel">>,
  scales: ReadonlyArray<number>,
): PictureFix | undefined {
  const first = floors[0];
  if (first === undefined) return undefined;
  const samples = drawnSamples(picture);
  if (samples.points.length < 4) return undefined;
  const measured = floors.slice(0, FIT_INSTANCES);
  const overlap = (turn: number, metresPerPixel: number) =>
    measured.reduce((sum, floor) => sum + overlapOf(samples, floor, turn, metresPerPixel), 0) /
    measured.length;
  const turns = new Set([0, 90, -90, 180]);
  const walls = wallAngle(picture);
  if (walls.strength >= WALL_STRENGTH && Math.abs(walls.angle) >= WALL_SLACK) {
    for (const quarter of [0, 90, -90, 180]) turns.add(normalTurn(quarter - walls.angle));
  }
  const stored = first.metresPerPixel;
  const sizes = [stored, ...scales.filter((scale) => Math.abs(scale / stored - 1) > 1e-6)];
  const candidates = [...turns].flatMap((turn) =>
    sizes.map((metresPerPixel) => ({
      turn,
      metresPerPixel,
      overlap: overlap(turn, metresPerPixel),
    })),
  );
  const before = candidates[0]?.overlap ?? 0;
  const best = Math.max(...candidates.map((candidate) => candidate.overlap));
  // The smallest change among the ties: the stored scale first, then the smallest turn.
  const chosen = candidates
    .filter((candidate) => candidate.overlap >= best - TIE)
    .toSorted(
      (p, q) =>
        Number(p.metresPerPixel !== stored) - Number(q.metresPerPixel !== stored) ||
        Math.abs(p.turn) - Math.abs(q.turn) ||
        q.overlap - p.overlap,
    )[0];
  if (chosen === undefined || (chosen.turn === 0 && chosen.metresPerPixel === stored)) {
    return undefined;
  }
  if (chosen.overlap - before < MIN_GAIN || chosen.overlap < MIN_OVERLAP) return undefined;
  return {
    turn: chosen.turn,
    metresPerPixel: chosen.metresPerPixel,
    before,
    after: chosen.overlap,
  };
}
