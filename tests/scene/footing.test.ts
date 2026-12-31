import { expect, test } from "vitest";
import { indoorFooting, outdoorFooting } from "../../src/scene/footing.ts";
import { CUTOUT, SHEET_STRIDE } from "../../src/scene/library.ts";

function plank(z: number, material = SHEET_STRIDE, width = 70, offset = 0) {
  const vertices = new Int16Array(
    [
      [-100, -width],
      [100, -width],
      [100, width],
      [-100, width],
    ].flatMap(([x, y]) => [x!, y!, 0, 0, 0, material]),
  );
  const model = {
    vertices,
    radius: 2,
    indices: new Uint16Array([0, 1, 2, 2, 3, 0]),
    tier: 0,
    cutout: false,
  };
  const matrices = new Float32Array([0, 1, 0, -1, 0, 0, 0, 0, 1, 13 + offset, -20, z]);
  return { placed: [{ id: 1, model, matrices }] };
}

test("a bridge supports the body above water even between two rotated boards", () => {
  const deck = [plank(1.4, SHEET_STRIDE, 40, -0.42), plank(1.4, SHEET_STRIDE, 40, 0.42)];
  expect(outdoorFooting(13, -20, 0, 1.8, [plank(1.1), ...deck], -13)).toBeCloseTo(1.4);
  expect(outdoorFooting(13, -22, 0, 1.8, deck)).toBe(0);
});

test("a matching elevated encounter can use a battlement above an otherwise clear route", () => {
  const parts = [plank(12), plank(12.6)];
  expect(outdoorFooting(13, -20, 1, 2, parts, 12.1)).toBeCloseTo(12.6);
  expect(outdoorFooting(13, -20, 1, 2, parts, 18)).toBe(1);
  expect(outdoorFooting(13, -20, 1, 2, parts)).toBe(1);
});

test("roof materials, foliage and a thin crest do not supply footing", () => {
  const parts = [plank(1, 0), plank(1, CUTOUT), plank(1, SHEET_STRIDE, 4, 0.1)];
  expect(outdoorFooting(13, -20, 0, 2, parts)).toBe(0);
});

test("a room uses the closest supported floor in local elevation coordinates", () => {
  const mesh = {
    points: new Float32Array([0, 1.5].flatMap((z) => [-2, -2, z, 0, 2, -2, z, 0, 0, 2, z, 0])),
    normals: new Int8Array(18),
    indices: new Uint32Array([0, 1, 2, 3, 4, 5]),
  };
  expect(indoorFooting(0, 0, 11.8, { ...mesh, elevation: 10 })).toBe(11.5);
  expect(indoorFooting(0, 0, 11.8, mesh)).toBe(11.8);
  expect(indoorFooting(5, 5, 11.8, { ...mesh, elevation: 10 })).toBe(11.8);
});
