import { expect, test } from "vitest";
import {
  distanceAt,
  eyeOf,
  frameOf,
  project,
  resolutionAt,
  unproject,
} from "../../src/scene/camera.ts";
import { clampView, MAX_TILT, roundView } from "../../src/scene/view.ts";

const SIZE = [1000, 800] as const;
const level = () => 12;

test("seen from above, a metre is as many pixels as on the 2D map", () => {
  const frame = frameOf({ x: 100, y: 50, resolution: 0.5 }, { turn: 0, tilt: 0 }, SIZE, level);
  const east = project(frame, 110, 50, 12)!;
  const north = project(frame, 100, 60, 12)!;
  expect(east.x).toBeCloseTo(500 + 20, 1);
  expect(north.y).toBeCloseTo(400 - 20, 1);
  expect(resolutionAt(distanceAt(0.5, 800), 800)).toBeCloseTo(0.5, 9);
});

test("a turn of 90 degrees puts the east at the top", () => {
  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 90, tilt: 0 }, SIZE, level);
  const east = project(frame, 50, 0, 12)!;
  expect(east.x).toBeCloseTo(500, 1);
  expect(east.y).toBeLessThan(400);
});

test.each([
  [0, 0],
  [0, 50],
  [135, 71],
  [60, MAX_TILT],
  [300, 30],
])("a pixel of the ground at turn %i and tilt %i leads back to its place", (turn, tilt) => {
  const frame = frameOf({ x: -300, y: 700, resolution: 0.4 }, { turn, tilt }, SIZE, level);
  expect(project(frame, -300, 700, 12)).toMatchObject({ x: 500, y: 400 });
  const seen = project(frame, -280, 660, 12)!;
  const [x, y] = unproject(frame, seen.x, seen.y)!;
  expect(x).toBeCloseTo(-280, 4);
  expect(y).toBeCloseTo(660, 4);
});

test("the sky has no place on the ground, and what is behind the eye has no pixel", () => {
  const frame = frameOf({ x: 0, y: 0, resolution: 0.2 }, { turn: 0, tilt: 71 }, SIZE, level);
  expect(unproject(frame, 500, 0)).toBeUndefined();
  expect(project(frame, 0, -5000, 12)).toBeUndefined();
});

test("a dungeon pick stays on the chosen floor while the camera descends", () => {
  const view = { turn: 38, tilt: 51 };
  for (const altitude of [82, 63, 41]) {
    const frame = frameOf({ x: 30, y: 80, resolution: 0.1 }, view, SIZE, level, altitude);
    const point = project(frame, 32, 84, 41)!;
    const [x, y] = unproject(frame, point.x, point.y, 41)!;
    expect(x).toBeCloseTo(32, 6);
    expect(y).toBeCloseTo(84, 6);
    expect(unproject(frame, point.x, point.y, eyeOf(frame)[2] + 1)).toBeUndefined();
  }
});

test("close in, the eye rises over a slope behind it", () => {
  const slope = (_: number, y: number) => Math.max(0, -y);
  const frame = frameOf({ x: 0, y: 0, resolution: 0.05 }, { turn: 0, tilt: 71 }, SIZE, slope);
  const [x, y, z] = eyeOf(frame);
  expect(z).toBeGreaterThan(slope(x, y));
});

test("a view stays within what the camera can do", () => {
  expect(clampView({ turn: -30, tilt: 120 })).toEqual({ turn: 330, tilt: MAX_TILT });
  expect(roundView({ turn: 359.99, tilt: 12.34 })).toEqual({ turn: 0, tilt: 12.3 });
});

test("a distant ridge behind the target cannot bury the eye at full tilt", () => {
  const ridge = (_: number, y: number) => Math.max(0, -y * 0.42);
  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 0, tilt: MAX_TILT }, SIZE, ridge);
  const [x, y, z] = eyeOf(frame);
  expect(z).toBeGreaterThan(ridge(x, y));
});

test("a ridge between two valleys stays below the sightline at full tilt", () => {
  const terrain = (_: number, y: number) => Math.max(0, 200 - Math.abs(y + 390));
  const frame = frameOf({ x: 0, y: 0, resolution: 1 }, { turn: 0, tilt: MAX_TILT }, SIZE, terrain);
  const [, y, z] = eyeOf(frame);
  expect((z * -390) / y).toBeGreaterThan(terrain(0, -390));
});
