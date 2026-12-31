import { expect, test } from "vitest";
import { refineRelief } from "../../tools/atlas3d/ridges.ts";

test("keeps sharp ridges and both sides of a saddle without subdividing a planar slope", () => {
  const heights = Float32Array.from({ length: 13 ** 2 }, (_, i) => 35 + (i % 13) * 3);
  heights[2 * 13 + 4]! += 6;
  heights[10 * 13 + 10]! -= 5;
  const mask = new Uint8Array(9);
  mask[4] = 1;
  refineRelief(mask, heights, 4);
  expect([...mask]).toEqual([1, 1, 0, 0, 1, 0, 0, 0, 1]);
});

test("spends the extra budget on the largest errors above sea level and keeps existing patches", () => {
  const heights = new Float32Array(9 ** 2).fill(-40);
  heights[2 * 9 + 2] = -8;
  heights[2 * 9 + 6] = 26;
  heights[6 * 9 + 6] = 11;
  const mask = Uint8Array.of(0, 0, 1, 0);
  refineRelief(mask, heights, 4, 1);
  expect([...mask]).toEqual([0, 1, 1, 0]);
});
