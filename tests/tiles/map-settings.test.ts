import { join } from "node:path";
import { expect, test } from "vitest";
import { type Game, openGame } from "../../tools/extract/game.ts";
import {
  parseMapSettingsTable,
  readMapSettings,
  settingsFromWorldDescription,
} from "../../tools/extract/map-settings.ts";
import {
  type RegionSource,
  WORLD_DESCRIPTION_CLASS,
  discoverRegions,
} from "../../tools/extract/regions.ts";
import { storedFields } from "../../tools/extract/stored-fields.ts";
import { FIXTURE_PARTS, type FixturePart, buildFixtureGame } from "../../tools/fixtures/build.ts";
import { tilesPart } from "../../tools/fixtures/tiles.ts";
import { prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { corruptInput, tempDir } from "../extraction/helpers.ts";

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

const ROW = TABLE.indexOf("fixture_land");
const refused = (table: string): unknown =>
  corruptInput(() => parseMapSettingsTable(table, "t.csv"));

test("a missing column or a cell that is not a number names the file and the column", () => {
  // `CorruptInput` carries its text in `reason`, not in `message`, so the reason is matched.
  expect(refused(TABLE.replace("tile number", "tiles"))).toMatchObject({
    file: "t.csv",
    offset: 0,
    reason: expect.stringContaining("tile number"),
  });
  expect(refused(TABLE.replace("512.0;2.0", "wide;2.0"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: expect.stringContaining("world size"),
  });
});

test("a missing column is refused before any row is read, and in a table without rows", () => {
  const missing = { file: "t.csv", offset: 0, reason: "the column tile number is missing" };
  expect(refused(HEADER.replace("tile number", "tiles"))).toMatchObject(missing);
  expect(
    refused(TABLE.replace("tile number", "tiles").replace("512.0;2.0", "wide;2.0")),
  ).toMatchObject(missing);
});

test("a row with fewer or more cells than the header is refused at its line", () => {
  expect(refused(TABLE.replace(";0.5;1;AN_FixtureLand;", ";1;AN_FixtureLand;"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "the row has 27 cells, the header 28",
  });
  expect(
    refused(TABLE.replace(";-1024;1024;-1024;1024;-1024;", ";-1024;1;1024;-1024;1024;-1024;")),
  ).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "the row has 29 cells, the header 28",
  });
});

test("a map area that is repeated is refused at its second row", () => {
  const row = TABLE.slice(ROW, TABLE.indexOf("\r\n", ROW));
  const twice = `${TABLE}${row}\r\n`;
  expect(refused(twice)).toMatchObject({
    file: "t.csv",
    offset: TABLE.length,
    reason: "the map area AN_FixtureLand is repeated",
  });
});

test("an empty map area, an empty number cell and a padded number cell are refused at their line", () => {
  expect(refused(TABLE.replace(";AN_FixtureLand;", ";;"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "the row has no map area",
  });
  expect(refused(TABLE.replace("512.0;2.0", ";2.0"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: 'the world size of AN_FixtureLand is not a finite number: ""',
  });
  expect(refused(TABLE.replace("512.0;2.0", " 512.0;2.0"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: 'the world size of AN_FixtureLand is not a finite number: " 512.0"',
  });
});

test("a blank line between rows is skipped", () => {
  const spaced = TABLE.replace("\r\nfixture_land", "\r\n\r\n  \r\nfixture_land");
  expect(parseMapSettingsTable(spaced, "t.csv")).toEqual(parseMapSettingsTable(TABLE, "t.csv"));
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

const [settingsTable] = tilesPart.resources;
const tablePath = settingsTable!.path;

/** Fixture Land's row of the fixture's settings table. */
const FIXTURE_ROW = {
  worldSize: 512,
  tileCount: 2,
  minimapTextureSize: 64,
  interiorTextureSize: 2048,
  mapTextureSize: 64,
  minLod: 0,
  maxLod: 1,
  visible: { minX: -1024, maxX: 1024, minY: -1024, maxY: 1024 },
};
/** The settings of Fixture Land's first world description below. */
const DESCRIBED = {
  worldSize: 1024,
  tileCount: 4,
  minimapTextureSize: 128,
  interiorTextureSize: 2048,
  mapTextureSize: 256,
  minLod: 1,
  maxLod: 2,
  visible: { minX: -512, maxX: 512, minY: -256, maxY: 256 },
};

/** A `.reddlc` with three world descriptions: one without sizes, then two of Fixture Land, of which the first counts. */
const worldDescriptions: FixturePart = {
  resources: [
    {
      bundle: "bob.bundle",
      path: "dlc/bob/activation_bob.reddlc",
      compression: 0,
      bytes: writeResource({
        chunks: [
          {
            className: WORLD_DESCRIPTION_CLASS,
            properties: [prop("worldName", "String", "other_land")],
          },
          {
            className: WORLD_DESCRIPTION_CLASS,
            properties: [
              prop("worldName", "String", "fixture_land"),
              prop("worldMiniMapSize", "Float", DESCRIBED.worldSize),
              prop("worldMiniMapTileCount", "Int32", DESCRIBED.tileCount),
              prop("worldMiniMapExteriorTextureSize", "Int32", DESCRIBED.minimapTextureSize),
              prop("worldMiniMapInteriorTextureSize", "Int32", DESCRIBED.interiorTextureSize),
              prop("worldMiniMapTextureSize", "Int32", DESCRIBED.mapTextureSize),
              prop("worldMiniMapMinLod", "Int32", DESCRIBED.minLod),
              prop("worldMiniMapMaxLod", "Int32", DESCRIBED.maxLod),
              prop("worldMiniMapVminX", "Int32", DESCRIBED.visible.minX),
              prop("worldMiniMapVmaxX", "Int32", DESCRIBED.visible.maxX),
              prop("worldMiniMapVminY", "Int32", DESCRIBED.visible.minY),
              prop("worldMiniMapVmaxY", "Int32", DESCRIBED.visible.maxY),
            ],
          },
          {
            className: WORLD_DESCRIPTION_CLASS,
            properties: [
              prop("worldName", "String", "fixture_land"),
              prop("worldMiniMapSize", "Float", 2048),
              prop("worldMiniMapTileCount", "Int32", 8),
            ],
          },
        ],
      }),
    },
  ],
  textures: [],
  strings: [],
};

/** `read` of the game built from `parts`, which is closed afterwards. */
const withGame = <T>(parts: ReadonlyArray<FixturePart>, read: (game: Game) => T): T => {
  const root = join(tempDir("atlas-settings-"), "game");
  buildFixtureGame(root, parts);
  const game = openGame(root);
  try {
    return read(game);
  } finally {
    game.close();
  }
};

const fixtureLand = withGame(FIXTURE_PARTS, (game) => discoverRegions(game)[0]!);
const withAreas = (...areaNames: ReadonlyArray<string>): RegionSource => ({
  ...fixtureLand,
  areaNames,
});

test("a region's settings are the table's row of its first area with a positive world size", () => {
  withGame(FIXTURE_PARTS, (game) => {
    expect(fixtureLand.areaNames).toEqual(["AN_FixtureLand"]);
    expect(readMapSettings(game, fixtureLand)).toEqual(FIXTURE_ROW);
    expect(readMapSettings(game, withAreas("AN_Undefined", "AN_FixtureLand"))).toEqual(FIXTURE_ROW);
    // Without a world description, an area whose row is all zeros or absent gives nothing.
    expect(readMapSettings(game, withAreas("AN_Undefined"))).toBeUndefined();
    expect(readMapSettings(game, withAreas("AN_Nowhere"))).toBeUndefined();
  });
});

test("without such a row, the first world description of the region's world gives the settings", () => {
  withGame([...FIXTURE_PARTS, worldDescriptions], (game) => {
    expect(readMapSettings(game, fixtureLand)).toEqual(FIXTURE_ROW);
    expect(readMapSettings(game, withAreas("AN_Undefined"))).toEqual(DESCRIBED);
    expect(readMapSettings(game, withAreas("AN_Nowhere"))).toEqual(DESCRIBED);
    // A description without a world size gives nothing.
    expect(readMapSettings(game, { ...withAreas(), gameWorld: "other_land" })).toBeUndefined();
  });
});

test("a game without the table is not an error", () => {
  const withoutTable = FIXTURE_PARTS.map((part) =>
    part === tilesPart ? { ...part, resources: [] } : part,
  );
  withGame([...withoutTable, worldDescriptions], (game) => {
    expect(game.find(tablePath)).toBeUndefined();
    expect(readMapSettings(game, fixtureLand)).toEqual(DESCRIBED);
  });
  withGame(withoutTable, (game) => {
    expect(readMapSettings(game, fixtureLand)).toBeUndefined();
  });
});

test("a damaged table in the game is corrupt input that names the table", () => {
  const text = new TextDecoder().decode(settingsTable!.bytes).replace("tile number", "tiles");
  const damaged = FIXTURE_PARTS.map((part) =>
    part === tilesPart
      ? { ...part, resources: [{ ...settingsTable!, bytes: new TextEncoder().encode(text) }] }
      : part,
  );
  withGame(damaged, (game) => {
    expect(corruptInput(() => readMapSettings(game, fixtureLand))).toMatchObject({
      file: tablePath,
      offset: 0,
      reason: "the column tile number is missing",
    });
  });
});
