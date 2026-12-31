// A 40 m square region for the packer: four chunks of two by two 10 m cells.
import type { ModelSource, SceneSource } from "../../tools/scene/source.ts";
import { DRY } from "../../src/scene/terrain.ts";

export const CELLS = 4;
const SIDE = CELLS + 1;
const SPLIT = 2;

const placement = (x: number, y: number, z: number): Array<number> => [
  ...[10_000, 0, 0, 0, 10_000, 0, 0, 0, 10_000],
  ...[x * 100, y * 100, z * 100],
];
const model = (tier: number, places: ReadonlyArray<ReadonlyArray<number>>): ModelSource => ({
  tier,
  placements: Int32Array.from(places.flat()),
  // The corners (0, 0, 0), (100, 0, 0) and (0, 100, 0) cm, plane by plane as differences.
  vertices: Int16Array.from([
    ...[0, 100, -100],
    ...[0, 0, 100],
    ...[0, 0, 0],
    ...[0, 1024, -1024],
    ...[0, 0, 1024],
    ...[7, 7, 7],
  ]),
  indices: Uint16Array.of(0, 1, 1),
});

/** Ground that rises 1 m per 10 m going east, from -2 m. */
export const heightAt = (x: number): number => -2 + (x + 20) / 10;

export const source = (over: Partial<SceneSource> = {}): SceneSource => ({
  region: "fixture-land",
  world: { minX: -20, minY: -20, size: 40 },
  heights: {
    grid: Float32Array.from({ length: SIDE ** 2 }, (_, at) => heightAt(-20 + (at % SIDE) * 10)),
    cells: CELLS,
  },
  patches: {
    split: SPLIT,
    step: 0.01,
    // The two western cells of the second row: a bump of 3 m on the edge they share.
    cells: Uint32Array.of(4, 5),
    heights: Int16Array.from([
      ...[0, 50, 100, 0, 50, 300, 0, 50, 100],
      ...[0, 50, 100, 200, 50, 100, 0, 50, 100],
    ]),
  },
  water: Float32Array.from({ length: SIDE ** 2 }, (_, at) => (at % SIDE < 2 ? -0.5 : DRY)),
  roads: Uint8Array.from({ length: 16 }, (_, at) => at),
  cover: new Uint8Array(64).fill(3),
  ground: Uint8Array.of(1),
  surfaces: Uint8Array.of(2),
  sheets: {
    roof: { size: 1, images: [Uint8Array.of(3)] },
    facade: { size: 1, images: [Uint8Array.of(4), Uint8Array.of(5)] },
    prop: { size: 1, images: [] },
  },
  roofTint: [1, 1, 1],
  models: [
    // In every chunk, in one, and in none.
    model(0, [
      placement(-15, -15, 0),
      placement(15, -15, 2),
      placement(-15, 15, 0),
      placement(15, 15, 9),
    ]),
    model(2, [placement(12, 12, 1), placement(13, 12, 1)]),
    model(1, []),
  ],
  species: [
    {
      name: "oak",
      height: 10,
      span: 1,
      step: 0.5,
      near: { vertices: new Uint16Array(27), indices: Uint16Array.of(0, 1, 2) },
      mid: { vertices: new Uint16Array(27), indices: Uint16Array.of(0, 1, 2) },
      leaf: Uint8Array.of(6),
    },
  ],
  trees: [
    { kind: 0, x: 15, y: -5, height: 20 },
    // Its foot is under the water.
    { kind: 0, x: -20, y: -5, height: 20 },
  ],
  ...over,
});
