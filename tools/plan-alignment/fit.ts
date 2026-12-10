// Fits a plan's drawn floor to a reference: the shift, turn and scale about the floor's centre that
// score best, searched on a coarse grid and refined by a pattern search. Two references are used:
// the roofs painted on the tiles, and the game's trigger outline.
import type { PlanePoint } from "../../src/interiors/model.ts";
import { RING_METRES } from "../extract/picture-fit.ts";

// A point of a drawn outline with its outward normal, both in world metres.
export interface OutlinePoint extends PlanePoint {
  readonly nx: number;
  readonly ny: number;
}

export interface Correction {
  readonly dx: number;
  readonly dy: number;
  // Degrees, counter-clockwise with y north.
  readonly rotation: number;
  readonly scale: number;
}

export interface Fit extends Correction {
  readonly score: number;
  // The score of the floor as drawn.
  readonly baseline: number;
  // True when a parameter ended on the edge of the search.
  readonly atLimit: boolean;
  readonly centre: PlanePoint;
  readonly apply: (points: ReadonlyArray<PlanePoint>) => ReadonlyArray<PlanePoint>;
}

export interface Limits {
  readonly shiftMetres: number;
  readonly turnDegrees: number;
  readonly minScale: number;
  readonly maxScale: number;
}

export const DEFAULT_LIMITS: Limits = {
  shiftMetres: 5,
  turnDegrees: 30,
  minScale: 0.55,
  maxScale: 1.8,
};

// A score of a correction, higher is better.
export type Scorer = (move: Mover, coarse: boolean) => number;
export type Mover = {
  readonly point: (point: PlanePoint) => PlanePoint;
  readonly normal: (nx: number, ny: number) => PlanePoint;
};

function moverOf(centre: PlanePoint, correction: Correction): Mover {
  const angle = (correction.rotation * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  return {
    point: ({ x, y }) => {
      const ax = x - centre.x;
      const ay = y - centre.y;
      return {
        x: centre.x + correction.scale * (cos * ax - sin * ay) + correction.dx,
        y: centre.y + correction.scale * (sin * ax + cos * ay) + correction.dy,
      };
    },
    normal: (nx, ny) => ({ x: cos * nx - sin * ny, y: sin * nx + cos * ny }),
  };
}

const IDENTITY: Correction = { dx: 0, dy: 0, rotation: 0, scale: 1 };

export function fitSimilarity(
  centre: PlanePoint,
  score: Scorer,
  limits: Limits = DEFAULT_LIMITS,
): Fit {
  const evaluate = (correction: Correction, coarse: boolean) =>
    score(moverOf(centre, correction), coarse);
  const baseline = evaluate(IDENTITY, false);
  const inLimits = (c: Correction) =>
    Math.abs(c.rotation) <= limits.turnDegrees + 1e-9 &&
    c.scale >= limits.minScale - 1e-9 &&
    c.scale <= limits.maxScale + 1e-9 &&
    Math.abs(c.dx) <= limits.shiftMetres + 1e-9 &&
    Math.abs(c.dy) <= limits.shiftMetres + 1e-9;
  const coarse: Array<{ readonly correction: Correction; readonly score: number }> = [];
  const logMin = Math.log(limits.minScale);
  const logMax = Math.log(limits.maxScale);
  for (let rotation = -limits.turnDegrees; rotation <= limits.turnDegrees + 1e-9; rotation += 3) {
    for (let logScale = logMin; logScale <= logMax + 1e-9; logScale += 0.08) {
      for (let dx = -limits.shiftMetres; dx <= limits.shiftMetres + 1e-9; dx += 1) {
        for (let dy = -limits.shiftMetres; dy <= limits.shiftMetres + 1e-9; dy += 1) {
          const correction = { dx, dy, rotation, scale: Math.exp(logScale) };
          coarse.push({ correction, score: evaluate(correction, true) });
        }
      }
    }
  }
  coarse.sort((a, b) => b.score - a.score);
  let best = { correction: IDENTITY, score: baseline };
  for (const start of [{ correction: IDENTITY }, ...coarse.slice(0, 5)]) {
    let current = start.correction;
    let value = evaluate(current, false);
    let steps = { shift: 0.5, rotation: 1.5, logScale: 0.04 };
    while (steps.shift > 0.02) {
      let improved = false;
      const trials: ReadonlyArray<Correction> = [
        { ...current, dx: current.dx + steps.shift },
        { ...current, dx: current.dx - steps.shift },
        { ...current, dy: current.dy + steps.shift },
        { ...current, dy: current.dy - steps.shift },
        { ...current, rotation: current.rotation + steps.rotation },
        { ...current, rotation: current.rotation - steps.rotation },
        { ...current, scale: current.scale * Math.exp(steps.logScale) },
        { ...current, scale: current.scale * Math.exp(-steps.logScale) },
      ];
      for (const trial of trials) {
        if (!inLimits(trial)) continue;
        const trialValue = evaluate(trial, false);
        if (trialValue > value + 1e-9) {
          value = trialValue;
          current = trial;
          improved = true;
        }
      }
      if (!improved) {
        steps = {
          shift: steps.shift / 2,
          rotation: steps.rotation / 2,
          logScale: steps.logScale / 2,
        };
      }
    }
    if (value > best.score + 1e-9) best = { correction: current, score: value };
  }
  const c = best.correction;
  const move = moverOf(centre, c);
  return {
    ...c,
    score: best.score,
    baseline,
    atLimit:
      Math.abs(c.rotation) >= limits.turnDegrees - 0.5 ||
      c.scale <= limits.minScale * 1.01 ||
      c.scale >= limits.maxScale * 0.99 ||
      Math.abs(c.dx) >= limits.shiftMetres - 0.1 ||
      Math.abs(c.dy) >= limits.shiftMetres - 0.1,
    centre,
    apply: (points) => points.map(move.point),
  };
}

// A field over a window of the tiles, sampled bilinearly at world points.
export interface Field {
  readonly width: number;
  readonly height: number;
  readonly values: Float32Array;
  readonly toPixel: (point: PlanePoint) => PlanePoint;
}

export function sampleField(field: Field, point: PlanePoint): number {
  const { x, y } = field.toPixel(point);
  if (x < 0 || y < 0 || x > field.width - 1 || y > field.height - 1) return 0;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(field.width - 1, x0 + 1);
  const y1 = Math.min(field.height - 1, y0 + 1);
  const fx = x - x0;
  const fy = y - y0;
  const at = (xx: number, yy: number) => field.values[yy * field.width + xx] ?? 0;
  return (
    (at(x0, y0) * (1 - fx) + at(x1, y0) * fx) * (1 - fy) +
    (at(x0, y1) * (1 - fx) + at(x1, y1) * fx) * fy
  );
}

// Shared with the picture fit's roof check: one ring just outside the walls, so the score peaks
// where the drawn edge meets the roof edge instead of anywhere inside a wide band.

// Roof agreement: the roof share under the drawn floor less the roof share on a ring just outside
// its walls. A floor too small leaves roof on the ring; one too large or off covers ground.
export function roofScorer(
  roof: Field,
  inside: ReadonlyArray<PlanePoint>,
  outline: ReadonlyArray<OutlinePoint>,
): Scorer {
  const thin = <A>(points: ReadonlyArray<A>, most: number) => {
    const step = Math.max(1, Math.ceil(points.length / most));
    return points.filter((_, at) => at % step === 0);
  };
  const coarseInside = thin(inside, 150);
  const coarseOutline = thin(outline, 150);
  const fineInside = thin(inside, 1200);
  const fineOutline = thin(outline, 1200);
  return (move, coarse) => {
    const ins = coarse ? coarseInside : fineInside;
    const outs = coarse ? coarseOutline : fineOutline;
    let onRoof = 0;
    for (const point of ins) onRoof += sampleField(roof, move.point(point));
    let ring = 0;
    for (const point of outs) {
      const at = move.point(point);
      const normal = move.normal(point.nx, point.ny);
      ring += sampleField(roof, {
        x: at.x + normal.x * RING_METRES,
        y: at.y + normal.y * RING_METRES,
      });
    }
    return onRoof / Math.max(1, ins.length) - ring / Math.max(1, outs.length);
  };
}

// Trigger agreement: the IoU of the drawn floor and the trigger outlines, the floor's area being
// `area` square metres at scale 1.
export function footprintScorer(
  inside: ReadonlyArray<PlanePoint>,
  area: number,
  polygons: ReadonlyArray<ReadonlyArray<PlanePoint>>,
): Scorer {
  const polygonArea = (polygon: ReadonlyArray<PlanePoint>) => {
    let twice = 0;
    polygon.forEach((corner, at) => {
      const next = polygon[(at + 1) % polygon.length] ?? corner;
      twice += corner.x * next.y - next.x * corner.y;
    });
    return Math.abs(twice / 2);
  };
  const total = polygons.reduce((sum, polygon) => sum + polygonArea(polygon), 0);
  const contains = (polygon: ReadonlyArray<PlanePoint>, point: PlanePoint) => {
    let hit = false;
    polygon.forEach((corner, at) => {
      const previous = polygon.at(at - 1) ?? corner;
      if (
        corner.y > point.y !== previous.y > point.y &&
        point.x <
          ((previous.x - corner.x) * (point.y - corner.y)) / (previous.y - corner.y) + corner.x
      ) {
        hit = !hit;
      }
    });
    return hit;
  };
  const step = Math.max(1, Math.ceil(inside.length / 150));
  const coarseInside = inside.filter((_, at) => at % step === 0);
  const fineStep = Math.max(1, Math.ceil(inside.length / 1200));
  const fineInside = inside.filter((_, at) => at % fineStep === 0);
  return (move, coarse) => {
    const points = coarse ? coarseInside : fineInside;
    let hits = 0;
    for (const point of points) {
      const at = move.point(point);
      if (polygons.some((polygon) => contains(polygon, at))) hits += 1;
    }
    const probe = move.point({ x: 1, y: 0 });
    const origin = move.point({ x: 0, y: 0 });
    const scale = Math.hypot(probe.x - origin.x, probe.y - origin.y);
    const drawn = area * scale * scale;
    const shared = (drawn * hits) / Math.max(1, points.length);
    return shared / (drawn + total - shared);
  };
}
