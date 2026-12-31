import { test, expect } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { plansOf } from "../../src/interiors/plans.ts";
import { rockCut } from "../../src/scene/cut.ts";
import { openPack, PackError } from "../../src/scene/pack.ts";
import { rooms } from "../../src/scene/underground.ts";
import { writeContainer } from "../../tools/scene/container.ts";
import { underground } from "../../tools/scene/underground.ts";
import { cavePiece, floor, index, rect } from "../builders.ts";

const plan = plansOf(
  index([
    cavePiece(
      "mine",
      floor("adit", "tunnel", { x: 10, y: 12 }, 0, rect(0, 0, 20, 20), -5, -1, [64, 64]),
    ),
  ]),
)[0]!;

const source = (name = "stone_wall") => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-room-"));
  const path = join(dir, "room.json");
  try {
    writeFileSync(
      path,
      JSON.stringify({
        models: [
          {
            name,
            points: [
              [1, 0, 0],
              [0, 2, 0],
              [-1, 0, 0.35],
            ],
            indices: [2, 0, 1],
          },
        ],
        plans: {
          [plan.id]: [
            [0, 0, 1, 0, -1, 0, 0, 0, 0, 1, 10, 12, -4],
            [0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 10, 12, 21],
          ],
        },
      }),
    );
    return underground(path);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test("restores a rotated game placement at its underground elevation and excludes another storey", async () => {
  const pack = await openPack(writeContainer(source()).buffer);
  const mesh = rooms(pack, plan, 0, () => -1)!;
  expect(mesh.elevation).toBe(-3);
  expect(Array.from(mesh.indices)).toEqual([2, 0, 1]);
  expect(Array.from(mesh.points.slice(0, 8))).toEqual([10, 13, -1, 3, 8, 12, -1, 3]);
  expect(mesh.points[10]).toBeCloseTo(-0.65);
  expect(rooms(pack, plan, 0, () => 100)).toBeUndefined();
});

test("one cave plan can retain two terrain beds above the same footprint", async () => {
  const pack = await openPack(writeContainer(source("cave_terrain_long_a")).buffer);
  const lower = plan.levels[0]![0]!;
  const upper = plansOf(
    index([
      cavePiece(
        "upper",
        floor("entrance", "tunnel", { x: 10, y: 12 }, 0, rect(0, 0, 20, 20), 20, 24, [64, 64]),
      ),
    ]),
  )[0]!.levels[0]![0]!;
  const joined = { ...plan, levels: [[lower, upper]] };
  const mesh = rooms(pack, joined, 0, () => -1)!;
  expect(mesh.descent).toBe(true);
  const heights = Array.from(mesh.indices, (i) => mesh.points[4 * i + 2]! + mesh.elevation);
  expect(Math.min(...heights)).toBeCloseTo(-4);
  expect(Math.max(...heights)).toBeCloseTo(21.35);
  const interiors = plan.interiors.map((item) => ({
    ...item,
    source: { ...item.source, depotPath: "levels/fixture_land/caves_dungeons.w2l" },
  }));
  expect(rooms(pack, { ...joined, interiors }, 0, () => -1)?.descent).toBe(false);
});

test("wall shells and muddy chests never supply the walkable cave bed", async () => {
  for (const name of [
    "cave_wall_long_no_floor",
    "cave_wall_big_no_floor_snow",
    "old_chest_muddy_container",
  ]) {
    const pack = await openPack(writeContainer(source(name)).buffer);
    const mesh = rooms(pack, plan, 0, () => -1)!;
    expect(mesh.points[3]).toBe(name.startsWith("cave_wall") ? 0 : 2);
  }
});

test("splitting a cave bed retains its footprint and winding", async () => {
  const pack = await openPack(writeContainer(source("cave_terrain_long_a")).buffer);
  const { points, indices } = rooms(pack, plan, 0, () => -1)!;
  expect(indices.length).toBeGreaterThan(3);
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 4,
      b = indices[i + 1]! * 4,
      c = indices[i + 2]! * 4;
    const twiceArea =
      (points[b]! - points[a]!) * (points[c + 1]! - points[a + 1]!) -
      (points[c]! - points[a]!) * (points[b + 1]! - points[a + 1]!);
    expect(twiceArea).toBeGreaterThan(0);
    area += twiceArea / 2;
  }
  expect(area).toBeCloseTo(2);
});

test("a partial placement cannot address another model", async () => {
  const data = source();
  data[plan.id] = { type: "i32", data: new Int32Array(10) };
  const pack = await openPack(writeContainer(data).buffer);
  expect(() => rooms(pack, plan, 0, () => 0)).toThrow(PackError);
});

test("an exposed shell needs no cut, a buried shell makes valid triangles", () => {
  const points = [];
  for (let i = 0; i < 25; i++) points.push((i % 5) * 0.4, Math.floor(i / 5) * 0.4, 0, 0);
  const mesh = {
    elevation: 3,
    points: Float32Array.from(points),
    normals: new Int8Array(points.length),
    indices: new Uint32Array(),
  };
  const box = [0, 0, 2, 2];
  expect(rockCut(mesh, box, () => 1)).toBeUndefined();
  const wall = rockCut(mesh, box, () => 6)!;
  expect(wall.indices.length).toBeGreaterThan(0);
  expect(wall.indices.every((i) => 4 * i < wall.points.length)).toBe(true);
  expect(wall.points.every(Number.isFinite)).toBe(true);
});
