import { test, expect } from "vitest";
import { frameOf } from "../../src/scene/camera.ts";
import { floorInView, passages } from "../../src/scene/dungeon.ts";

test("the cutaway keeps both chambers and rejects markers in the rock between them", () => {
  const mask = new Uint8Array(96 * 40);
  for (let y = 15; y < 25; y++) {
    mask.fill(1, y * 96 + 14, y * 96 + 30);
    mask.fill(1, y * 96 + 64, y * 96 + 81);
  }
  const room = passages(mask, 96, 40, -48, 20, 1);
  expect(room.contains(-28, 0)).toBe(true);
  expect(room.contains(22, -1)).toBe(true);
  expect(room.contains(0, 0)).toBe(false);
  expect(room.contains(-124, 0)).toBe(false);
  expect(room.indices.every((i) => i < room.points.length / 4)).toBe(true);
  expect(room.points.every(Number.isFinite)).toBe(true);
});

const CAVE = [-45, -30, 45, 30] as const;
const cameraAt = (x: number, y: number, resolution: number, tilt = 0) =>
  frameOf({ x, y, resolution }, { turn: 0, tilt }, [1000, 800], () => 0);

test.each([
  ["at the zoom that draws a cave", cameraAt(0, 0, 1.5), CAVE],
  ["close in on one passage", cameraAt(20, 10, 0.05, 50), CAVE],
  ["inside a floor larger than the screen", cameraAt(0, 0, 0.05, 50), [-900, -900, 900, 900]],
  ["on a small stair landing", cameraAt(0, 0, 0.05), [-1.5, -1.5, 1.5, 1.5]],
] as const)("the land is open %s", (_, frame, bounds) => {
  expect(floorInView(frame, bounds, -1.6)).toBe(true);
});

test.each([
  ["zoomed out", cameraAt(0, 0, 3), CAVE],
  ["panned off the floor", cameraAt(900, 0, 0.5), CAVE],
  ["with the floor behind the camera", cameraAt(0, 1500, 0.5, 60), CAVE],
  ["with the floor far off toward the horizon", cameraAt(0, -2500, 0.5, 71), CAVE],
  ["when a small floor is only a speck", cameraAt(0, 0, 1), [-3, -3, 3, 3]],
  ["for a floor without passages", cameraAt(0, 0, 0.5), [Infinity, Infinity, -Infinity, -Infinity]],
] as const)("the land and its pins stay %s", (_, frame, bounds) => {
  expect(floorInView(frame, bounds, -1.6)).toBe(false);
});
