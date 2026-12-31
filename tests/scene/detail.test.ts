import { expect, test } from "vitest";
import { distantIndices } from "../../src/scene/detail.ts";
import { uploadLevels } from "../../src/scene/prepare.ts";

const vertex = (x: number, y: number, u: number, material = 5) => [x, y, 0, u, 0, material];

test("small edges collapse without joining different materials or changing the source", () => {
  const vertices = Int16Array.of(
    ...vertex(0, 0, 0),
    ...vertex(1, 0, 1),
    ...vertex(100, 0, 10),
    ...vertex(0, 100, 0),
    ...vertex(1, 0, 0, 7),
    ...vertex(100, 0, 10, 7),
    ...vertex(0, 100, 0, 7),
  );
  const indices = Uint16Array.of(0, 1, 3, 1, 2, 3, 4, 5, 6);
  expect([...distantIndices(vertices, indices, 12)]).toEqual([0, 2, 3, 4, 5, 6]);
  expect([...indices]).toEqual([0, 1, 3, 1, 2, 3, 4, 5, 6]);
});

test("adjacent height cells stay distinct even on a cutout material", () => {
  const vertices = Int16Array.of(
    ...vertex(0, 0, 0, 16384),
    0,
    0,
    12,
    0,
    0,
    16384,
    ...vertex(100, 0, 0, 16384),
  );
  const indices = Uint16Array.of(0, 1, 2);
  expect(distantIndices(vertices, indices, 12)).toEqual(indices);
});

test("texture seams keep their own coordinates when two faces share a corner", () => {
  const vertices = Int16Array.of(
    ...vertex(0, 0, 0),
    ...vertex(100, 0, 0),
    ...vertex(0, 100, 128),
    ...vertex(0, 0, 2048),
    ...vertex(-100, 0, 512),
  );
  const indices = Uint16Array.of(0, 1, 2, 3, 2, 4);
  expect(distantIndices(vertices, indices, 28)).toEqual(indices);
});

test("city props gain distant levels while close-only props and water retain their indices", () => {
  const vertices = Int16Array.of(
    ...vertex(0, 0, 0),
    ...vertex(1, 0, 0),
    ...vertex(100, 0, 0),
    ...vertex(0, 100, 0),
  );
  const indices = Uint16Array.from(Array.from({ length: 40 }, () => [0, 1, 3, 1, 2, 3]).flat());
  const prop = { vertices, indices, tier: 1, radius: 3, cutout: false };
  const dry = uploadLevels(prop, indices, 0, true);
  expect(dry.levels.length).toBeGreaterThan(1);
  expect(dry.indices.subarray(0, indices.length)).toEqual(indices);
  expect(dry.levels[1]).toEqual({ step: 12, count: 3, offset: 2 * indices.length });
  expect([...dry.indices.subarray(indices.length)]).toEqual([0, 2, 3]);
  expect(uploadLevels(prop, indices, 0, false).indices).toBe(indices);
  expect(uploadLevels({ ...prop, tier: 2 }, indices, 0, true).indices).toBe(indices);
  const mixed = uploadLevels(prop, indices, 6, true);
  expect(mixed.indices).toBe(indices);
  expect(mixed.levels).toEqual([{ step: 0, count: indices.length - 6, offset: 12 }]);
});

test("distant faces keep the first winding and distinct texture seams after collapsing", () => {
  const vertices = Int16Array.of(
    ...vertex(0, 0, 0),
    ...vertex(1, 0, 0),
    ...vertex(100, 0, 10),
    ...vertex(0, 100, 30),
    ...vertex(0, 0, 256),
  );
  const indices = Uint16Array.from(
    Array.from({ length: 15 }, () => [3, 1, 2, 2, 0, 3, 4, 2, 3, 0, 1, 3]).flat(),
  );
  const prop = { vertices, indices, tier: 1, radius: 3, cutout: false };
  const dry = uploadLevels(prop, indices, 0, true);
  expect([...dry.indices.subarray(indices.length)]).toEqual([3, 0, 2, 4, 2, 3]);
});
