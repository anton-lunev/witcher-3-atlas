import { expect, test } from "vitest";
import { adjacentTiles } from "../../src/map/first-frame.ts";
import { firstTile } from "../../src/map/first-tile.ts";
import { BOTH, FINER, NONE } from "./atlas-map-fixture.ts";

test("the overview and adjacent zooms respect the manifest and the two-tile idle limit", () => {
  expect(firstTile(NONE)).toBeUndefined();
  expect(firstTile(BOTH)).toBe(
    "/data/regions/fixture-land/tiles/regional-0000000000000000/0/0/0.webp",
  );
  expect(adjacentTiles(NONE, [0, 0], 8)).toEqual([]);
  expect(adjacentTiles(BOTH, [128, 128], 8)).toEqual([]);
  expect(adjacentTiles(BOTH, [-128, 128], 8)).toEqual([
    "/data/regions/fixture-land/tiles/regional-0000000000000000/1/0/0.webp",
  ]);
  expect(adjacentTiles(BOTH, [-128, 128], 8, () => 2)).toEqual([firstTile(BOTH)]);
  expect(adjacentTiles(FINER, [0, 0], 2)).toHaveLength(1);
});
