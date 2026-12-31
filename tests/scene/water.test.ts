import { expect, test } from "vitest";
import { waterFirst } from "../../src/scene/renderer.ts";
import { DRY, waterRuns } from "../../src/scene/terrain.ts";

test("a basin reuses the fountain mesh and keeps complete triangles of each material", () => {
  const vertices = Int16Array.from(
    [4000, 4000, 4000, 8239, 8239, 8239, 8239].flatMap((slot) => [0, 0, 0, 0, 0, slot]),
  );
  const indices = Uint16Array.of(0, 1, 2, 3, 4, 5, 5, 6, 3);
  const model = { vertices, indices, tier: 0, radius: 2 };
  expect(waterFirst(model, 8239)).toEqual({
    order: Uint16Array.of(3, 4, 5, 5, 6, 3, 0, 1, 2),
    wetCorners: 6,
  });
  expect(waterFirst(model, undefined).order).toBe(indices);
  expect(waterFirst(model, 100).wetCorners).toBe(0);
  const river = { ...model, indices: indices.subarray(3) };
  expect(waterFirst(river, 8239).order).toBe(river.indices);
});

test("an uninterrupted sea takes one strip per row", () => {
  const spans: Array<readonly [number, number]> = [];
  waterRuns(new Float32Array(16), 4, (a, b) => spans.push([a, b]));
  expect(spans).toEqual([
    [0, 3],
    [4, 7],
    [8, 11],
  ]);
});

test("strips cover exactly the wet cells and preserve each change of elevation", () => {
  const levels = Float32Array.of(
    2,
    2,
    2,
    2,
    2,
    2,
    2,
    2,
    3,
    3,
    2,
    DRY,
    2,
    3,
    3,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    DRY,
  );
  const wet: Array<number> = [];
  waterRuns(levels, 5, (a, b) => {
    for (let i = a; i < b; i++) {
      wet.push(i);
      if (b - a > 1) {
        for (const k of [i, i + 1, i + 5, i + 6]) expect(levels[k]).toBe(levels[a]);
      }
    }
  });
  expect(wet).toEqual([0, 1, 2, 3, 7, 8, 12, 13, 15, 16, 17]);
});
