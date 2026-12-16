import { expect, test } from "vitest";
import { CLUSTER_DISTANCE } from "../../src/map/features.ts";
import { separatingResolution } from "../../src/map/selection.ts";

test("the resolution that parts a group is its closest pair's distance on either axis over the grouping distance", () => {
  const at = (x: number, y: number) => ({ position: { x, y } });
  expect(separatingResolution([at(0, 0), at(30, 4), at(100, 100)])).toBe(30 / CLUSTER_DISTANCE);
  expect(separatingResolution([at(0, 0), at(0, 0), at(0, 20)])).toBe(20 / CLUSTER_DISTANCE);
  expect(separatingResolution([at(5, 5), at(5, 5)])).toBeUndefined();
});
