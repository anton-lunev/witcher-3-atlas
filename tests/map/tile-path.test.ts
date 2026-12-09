import { execFileSync } from "node:child_process";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { TileLevel } from "../../src/data/schema.ts";
import { isListedTile, tilePath } from "../../src/map/tile-path.ts";

const layerOf = (...levels: ReadonlyArray<unknown>) => ({
  levels: levels.map((level) => Schema.decodeUnknownSync(TileLevel)(level)),
});
const LAYER = layerOf(
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 2, minX: 1, maxX: 3, minY: 0, maxY: 2, absent: [{ x: 2, y: 1 }] },
);

test("a tile's path is the template with its level, column and row", () => {
  expect(tilePath("tiles/outdoor-0123456789abcdef/{z}/{x}/{y}.webp", 3, 10, 8)).toBe(
    "tiles/outdoor-0123456789abcdef/3/10/8.webp",
  );
});

test("a tile is listed only inside its level's range and outside its absent list", () => {
  expect(isListedTile(LAYER, 0, 0, 0)).toBe(true);
  expect(isListedTile(LAYER, 2, 1, 0)).toBe(true);
  expect(isListedTile(LAYER, 2, 3, 2)).toBe(true);
  expect(isListedTile(LAYER, 2, 2, 1)).toBe(false); // absent
  expect(isListedTile(LAYER, 2, 0, 0)).toBe(false); // west of the range
  expect(isListedTile(LAYER, 2, 4, 0)).toBe(false); // east of the range
  expect(isListedTile(LAYER, 2, 1, 3)).toBe(false); // south of the range
  expect(isListedTile(LAYER, 1, 0, 0)).toBe(false); // no such level
  // a level without any tile has the empty box from 0 to -1
  const empty = layerOf({ z: 0, minX: 0, maxX: -1, minY: 0, maxY: -1, absent: [] });
  expect(isListedTile(empty, 0, 0, 0)).toBe(false);
});

test("Node loads the module on its own, without OpenLayers", () => {
  const url = new URL("../../src/map/tile-path.ts", import.meta.url).href;
  const script = `const m = await import(${JSON.stringify(url)}); console.log(m.tilePath("{z}/{x}/{y}", 1, 2, 3));`;
  expect(
    execFileSync(process.execPath, ["--input-type=module", "-e", script], { encoding: "utf8" }),
  ).toBe("1/2/3\n");
});
