import { expect, test } from "vitest";
import type { PlanePoint } from "../../src/interiors/model.ts";
import {
  type Field,
  type OutlinePoint,
  fitSimilarity,
  footprintScorer,
  roofScorer,
} from "../../tools/plan-alignment/fit.ts";
import { RING_METRES } from "../../tools/extract/picture-fit.ts";

// A drawn floor of 8 m × 4 m centred on the origin: its inside on a 0.25 m grid, and its walls
// with their outward normals.
const inside: Array<PlanePoint> = [];
for (let x = -3.875; x < 4; x += 0.25) for (let y = -1.875; y < 2; y += 0.25) inside.push({ x, y });
const outline: Array<OutlinePoint> = [];
for (let x = -4; x <= 4; x += 0.25) {
  outline.push({ x, y: -2, nx: 0, ny: -1 }, { x, y: 2, nx: 0, ny: 1 });
}
for (let y = -2; y <= 2; y += 0.25) {
  outline.push({ x: -4, y, nx: -1, ny: 0 }, { x: 4, y, nx: 1, ny: 0 });
}

// The floor moved by a known correction about the origin: turned, scaled, then shifted.
const truth = { dx: 1.5, dy: -1, rotation: 6, scale: 1.2 };
const rotation = (truth.rotation * Math.PI) / 180;
const toFloor = ({ x, y }: PlanePoint): PlanePoint => {
  const px = (x - truth.dx) / truth.scale;
  const py = (y - truth.dy) / truth.scale;
  return {
    x: Math.cos(rotation) * px + Math.sin(rotation) * py,
    y: -Math.sin(rotation) * px + Math.cos(rotation) * py,
  };
};

// The roofs: 1 over the moved floor, on a 0.25 m grid 40 m wide around the origin.
function roofField(isRoof: (point: PlanePoint) => boolean): Field {
  const size = 160;
  const values = new Float32Array(size * size);
  for (let row = 0; row < size; row += 1) {
    for (let col = 0; col < size; col += 1) {
      const point = { x: -20 + (col + 0.5) * 0.25, y: 20 - (row + 0.5) * 0.25 };
      values[row * size + col] = isRoof(point) ? 1 : 0;
    }
  }
  return {
    width: size,
    height: size,
    values,
    toPixel: ({ x, y }) => ({ x: (x + 20) / 0.25 - 0.5, y: (20 - y) / 0.25 - 0.5 }),
  };
}

const onFloor = (point: PlanePoint) => Math.abs(point.x) <= 4 && Math.abs(point.y) <= 2;

test("the roof fit recovers a known shift, turn and scale within its steps", () => {
  const roofs = roofField((point) => onFloor(toFloor(point)));
  const fit = fitSimilarity({ x: 0, y: 0 }, roofScorer(roofs, inside, outline));
  expect(Math.abs(fit.dx - truth.dx)).toBeLessThan(0.3);
  expect(Math.abs(fit.dy - truth.dy)).toBeLessThan(0.3);
  expect(Math.abs(fit.rotation - truth.rotation)).toBeLessThan(1.5);
  // Any floor whose walls stay inside the roof and within one ring of its edge scores the same:
  // the roofs resolve scale only to twice the ring over the floor's length, here 15%.
  expect(fit.scale).toBeGreaterThan(truth.scale * (1 - (2 * RING_METRES) / 8));
  expect(fit.scale).toBeLessThanOrEqual(truth.scale * 1.01);
  expect(fit.atLimit).toBe(false);
  expect(fit.score).toBeGreaterThan(fit.baseline);
});

test("a truth outside the search limits is flagged at the limit", () => {
  // A roof twice the floor's size cannot be reached within the scale limit of 1.8.
  const roofs = roofField(({ x, y }) => onFloor({ x: x / 2, y: y / 2 }));
  const fit = fitSimilarity({ x: 0, y: 0 }, roofScorer(roofs, inside, outline));
  expect(fit.atLimit).toBe(true);
});

test("the footprint fit lays the floor onto a trigger outline by overlap", () => {
  const trigger = [
    { x: -4, y: -2 },
    { x: 4, y: -2 },
    { x: 4, y: 2 },
    { x: -4, y: 2 },
  ].map(({ x, y }) => ({ x: x + 1, y: y + 0.5 }));
  const fit = fitSimilarity({ x: 0, y: 0 }, footprintScorer(inside, 32, [trigger]));
  expect(Math.abs(fit.dx - 1)).toBeLessThan(0.3);
  expect(Math.abs(fit.dy - 0.5)).toBeLessThan(0.3);
  expect(Math.abs(fit.scale - 1)).toBeLessThan(0.05);
  expect(fit.score).toBeGreaterThan(0.9);
});
