import { expect, test } from "vitest";
import {
  parseMapSettingsTable,
  settingsFromWorldDescription,
} from "../../tools/extract/map-settings.ts";
import { storedFields } from "../../tools/extract/stored-fields.ts";
import { corruptInput } from "../extraction/helpers.ts";

const HEADER =
  "map name;world size;tile number;minimap texture size;interior texture size;world map texture size;worldmap min lod;worldmap max lod;minimap texture extension;interior texture extension;world map extension (UNUSED!);vminx;vmaxx;vminy;vmaxy;sminx;smaxx;sminy;smaxy;minzoom;maxzoom;zoom12;zoom23;zoom34;gradient scale;preview_available;map area;";
const TABLE = [
  HEADER,
  "none;0.0;0.0;0.0;0.0;0.0;0;0;<whatever>;<whatever>;<whatever>;0;0;0;0;0;0;0;0;0;0;-1;-1;-1;1;0;AN_Undefined;",
  "fixture_land;512.0;2.0;64.0;2048.0;64.0;0;1;<jpg>;<png>;<png>;-1024;1024;-1024;1024;-1024;1024;-1024;1024;1;8;1;2;4;0.5;1;AN_FixtureLand;",
  "",
].join("\r\n");

test("the settings table is read by column name and keyed by map area", () => {
  const table = parseMapSettingsTable(TABLE, "minimap_settings.csv");
  expect([...table.keys()]).toEqual(["AN_Undefined", "AN_FixtureLand"]);
  expect(table.get("AN_FixtureLand")).toEqual({
    worldSize: 512,
    tileCount: 2,
    minimapTextureSize: 64,
    interiorTextureSize: 2048,
    mapTextureSize: 64,
    minLod: 0,
    maxLod: 1,
    visible: { minX: -1024, maxX: 1024, minY: -1024, maxY: 1024 },
  });
  expect(
    parseMapSettingsTable(TABLE.replaceAll("\r\n", "\n"), "t.csv").get("AN_FixtureLand")?.tileCount,
  ).toBe(2);
});

test("columns are found by name, not by position", () => {
  const swapped = TABLE.replace("world size;tile number", "tile number;world size").replace(
    "512.0;2.0;64.0",
    "2.0;512.0;64.0",
  );
  expect(parseMapSettingsTable(swapped, "t.csv").get("AN_FixtureLand")?.worldSize).toBe(512);
});

test("a missing column or a cell that is not a number names the file and the column", () => {
  // `CorruptInput` carries its text in `reason`, not in `message`, so the reason is matched.
  const missing = corruptInput(() =>
    parseMapSettingsTable(TABLE.replace("tile number", "tiles"), "t.csv"),
  );
  expect(missing).toMatchObject({
    file: "t.csv",
    offset: 0,
    reason: expect.stringContaining("tile number"),
  });
  const text = corruptInput(() =>
    parseMapSettingsTable(TABLE.replace("512.0;2.0", "wide;2.0"), "t.csv"),
  );
  expect(text).toMatchObject({
    file: "t.csv",
    offset: TABLE.indexOf("fixture_land"),
    reason: expect.stringContaining("world size"),
  });
});

test("a world description gives the same settings, with an absent number as 0 and a number of another type refused", () => {
  const properties = storedFields("bob.reddlc", "chunk 1", {
    worldName: "bob",
    worldMiniMapSize: 8000,
    worldMiniMapTileCount: 32,
    worldMiniMapExteriorTextureSize: 512,
    worldMiniMapInteriorTextureSize: 2048,
    worldMiniMapTextureSize: 1024,
    worldMiniMapMinLod: 2,
    worldMiniMapMaxLod: 4,
    worldMiniMapVminX: -660,
    worldMiniMapVmaxX: 600,
    worldMiniMapVminY: -740,
  });
  expect(settingsFromWorldDescription(properties)).toEqual({
    worldSize: 8000,
    tileCount: 32,
    minimapTextureSize: 512,
    interiorTextureSize: 2048,
    mapTextureSize: 1024,
    minLod: 2,
    maxLod: 4,
    visible: { minX: -660, maxX: 600, minY: -740, maxY: 0 },
  });
  expect(
    settingsFromWorldDescription(storedFields("bob.reddlc", "chunk 2", { worldName: "empty" })),
  ).toBeUndefined();
  const wrong = corruptInput(() =>
    settingsFromWorldDescription(
      storedFields("bob.reddlc", "chunk 3", { worldMiniMapSize: "8000" }),
    ),
  );
  expect(wrong).toMatchObject({
    file: "bob.reddlc",
    reason: "chunk 3: worldMiniMapSize is not a number",
  });
});
