import { expect, test } from "vitest";
import { type Game, openGame } from "../../tools/extract/game.ts";
import {
  MAP_SETTINGS_TABLE,
  type MapSettings,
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
import { FIXTURE_PARTS, type FixturePart } from "../../tools/fixtures/build.ts";
import { MAP_SETTINGS_TEXT, tilesPart } from "../../tools/fixtures/tiles.ts";
import { type FixtureProperty, prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { corruptInput, fixtureGame, text } from "../extraction/helpers.ts";

const TABLE = MAP_SETTINGS_TEXT;
const HEADER = TABLE.slice(0, TABLE.indexOf("\r\n"));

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

test("the settings table is read by column name and keyed by map area", () => {
  const table = parseMapSettingsTable(TABLE, "minimap_settings.csv");
  expect([...table.keys()]).toEqual(["AN_Undefined", "AN_FixtureLand"]);
  expect(table.get("AN_FixtureLand")).toEqual(FIXTURE_ROW);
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

/** The fixture table with Fixture Land's visible rectangle, in map units, replaced. */
const withVisible = (minX: number, maxX: number, minY: number, maxY: number): string =>
  TABLE.replace(";-1024;1024;-1024;1024;-1024;", `;${minX};${maxX};${minY};${maxY};-1024;`);

test("a row whose visible rectangle is inverted on either axis is refused at its line", () => {
  expect(refused(withVisible(1000, -1000, -1024, 1024))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "the visible rectangle of AN_FixtureLand is inverted: vminx 1000 is above vmaxx -1000",
  });
  expect(refused(withVisible(-1024, 1024, 5, 4))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "the visible rectangle of AN_FixtureLand is inverted: vminy 5 is above vmaxy 4",
  });
});

test("a visible rectangle of zero width or height is accepted, and so is one that the world square clamps to zero width", () => {
  const visibleOf = (table: string) =>
    parseMapSettingsTable(table, "t.csv").get("AN_FixtureLand")?.visible;
  expect(visibleOf(withVisible(300, 300, -1024, 1024))).toEqual({
    minX: 300,
    maxX: 300,
    minY: -1024,
    maxY: 1024,
  });
  expect(visibleOf(withVisible(-1024, 1024, 0, 0))).toMatchObject({ minY: 0, maxY: 0 });
  // Both values are beyond the east edge, so the published bounds are the edge on both sides.
  expect(visibleOf(withVisible(1500, 1200, -1024, 1024))).toMatchObject({ minX: 1500, maxX: 1200 });
});

test("a row whose tile number, texture size or level of detail is not a non-negative integer is refused at its line", () => {
  // tile number, then the three texture sizes, then the two levels of detail
  const withGrid = (cells: string): string =>
    TABLE.replace("512.0;2.0;64.0;2048.0;64.0;0;1;", `512.0;${cells};`);
  expect(refused(withGrid("2.5;64.0;2048.0;64.0;0;1"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "AN_FixtureLand has tile number 2.5, which is not a non-negative integer",
  });
  expect(refused(withGrid("2.0;64.0;2048.0;64.5;0;1"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "AN_FixtureLand has world map texture size 64.5, which is not a non-negative integer",
  });
  expect(refused(withGrid("2.0;64.0;2048.0;64.0;-1;1"))).toMatchObject({
    file: "t.csv",
    offset: ROW,
    reason: "AN_FixtureLand has worldmap min lod -1, which is not a non-negative integer",
  });
  // a row without a positive world size gives no settings and is not checked
  expect(
    parseMapSettingsTable(
      TABLE.replace("0.0;0.0;0.0;0.0;0.0;0;0;", "0.0;0.5;0.0;0.0;0.0;-1;0;"),
      "t.csv",
    ).get("AN_Undefined")?.tileCount,
  ).toBe(0.5);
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

/** The file that holds the fixture's world descriptions. */
const DESCRIPTION_FILE = "dlc/bob/activation_bob.reddlc";

/** A `.reddlc` with one world description for each list of properties, in that order. */
const descriptionFile = (
  ...descriptions: ReadonlyArray<ReadonlyArray<FixtureProperty>>
): FixturePart => ({
  resources: [
    {
      bundle: "bob.bundle",
      path: DESCRIPTION_FILE,
      compression: 0,
      bytes: writeResource({
        chunks: descriptions.map((properties) => ({
          className: WORLD_DESCRIPTION_CLASS,
          properties,
        })),
      }),
    },
  ],
  textures: [],
  strings: [],
});

/** Three world descriptions: one without sizes, then two of Fixture Land, of which the first counts. */
const worldDescriptions = descriptionFile(
  [prop("worldName", "String", "other_land")],
  [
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
  [
    prop("worldName", "String", "fixture_land"),
    prop("worldMiniMapSize", "Float", 2048),
    prop("worldMiniMapTileCount", "Int32", 8),
  ],
);

/** `read` of the game built from `parts`, which is closed afterwards. */
const withGame = <T>(parts: ReadonlyArray<FixturePart>, read: (game: Game) => T): T => {
  const game = openGame(fixtureGame(undefined, parts));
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
    expect(game.find(MAP_SETTINGS_TABLE)).toBeUndefined();
    expect(readMapSettings(game, fixtureLand)).toEqual(DESCRIBED);
  });
  withGame(withoutTable, (game) => {
    expect(readMapSettings(game, fixtureLand)).toBeUndefined();
  });
});

/**
 * One world description of Fixture Land, of the given world size and visible rectangle. The game stores the four
 * visible values as `Int32`. Here they are floats so that they can be infinite or NaN, as in a damaged or modded file.
 */
const describedAs = (worldSize: number, visible: MapSettings["visible"]): FixturePart =>
  descriptionFile([
    prop("worldName", "String", "fixture_land"),
    prop("worldMiniMapSize", "Float", worldSize),
    prop("worldMiniMapTileCount", "Int32", 4),
    prop("worldMiniMapVminX", "Float", visible.minX),
    prop("worldMiniMapVmaxX", "Float", visible.maxX),
    prop("worldMiniMapVminY", "Float", visible.minY),
    prop("worldMiniMapVmaxY", "Float", visible.maxY),
  ]);

test("a world description whose visible rectangle is inverted, or whose world size or a visible value is not a number boundsOf can use, is refused by world", () => {
  const read = (part: FixturePart): unknown =>
    withGame([...FIXTURE_PARTS, part], (game) =>
      corruptInput(() => readMapSettings(game, withAreas("AN_Nowhere"))),
    );
  expect(read(describedAs(1024, { minX: -512, maxX: 512, minY: 300, maxY: -300 }))).toMatchObject({
    file: DESCRIPTION_FILE,
    offset: 0,
    reason:
      "the visible rectangle of the world description of fixture_land is inverted: worldMiniMapVminY 300 is above worldMiniMapVmaxY -300",
  });
  expect(read(describedAs(Infinity, DESCRIBED.visible))).toMatchObject({
    file: DESCRIPTION_FILE,
    offset: 0,
    reason:
      "the world description of fixture_land has worldMiniMapSize Infinity, which is not a finite number",
  });
  expect(read(describedAs(1024, { ...DESCRIBED.visible, minX: NaN }))).toMatchObject({
    file: DESCRIPTION_FILE,
    offset: 0,
    reason:
      "the world description of fixture_land has worldMiniMapVminX NaN, which is not a finite number",
  });
});

test("a world description whose tile number, texture size or level of detail is not a non-negative integer is refused by world", () => {
  const read = (...properties: ReadonlyArray<FixtureProperty>): unknown =>
    withGame(
      [
        ...FIXTURE_PARTS,
        descriptionFile([
          prop("worldName", "String", "fixture_land"),
          prop("worldMiniMapSize", "Float", 1024),
          ...properties,
        ]),
      ],
      (game) => corruptInput(() => readMapSettings(game, withAreas("AN_Nowhere"))),
    );
  expect(read(prop("worldMiniMapTileCount", "Float", 2.5))).toMatchObject({
    file: DESCRIPTION_FILE,
    offset: 0,
    reason:
      "the world description of fixture_land has worldMiniMapTileCount 2.5, which is not a non-negative integer",
  });
  expect(
    read(
      prop("worldMiniMapTileCount", "Int32", 4),
      prop("worldMiniMapExteriorTextureSize", "Float", 127.5),
    ),
  ).toMatchObject({
    file: DESCRIPTION_FILE,
    offset: 0,
    reason:
      "the world description of fixture_land has worldMiniMapExteriorTextureSize 127.5, which is not a non-negative integer",
  });
  expect(
    read(prop("worldMiniMapTileCount", "Int32", 4), prop("worldMiniMapMaxLod", "Int32", -2)),
  ).toMatchObject({
    file: DESCRIPTION_FILE,
    offset: 0,
    reason:
      "the world description of fixture_land has worldMiniMapMaxLod -2, which is not a non-negative integer",
  });
});

test("an infinite visible value of a world description is accepted, because the bounds clamp it to the world edge", () => {
  const visible = { ...DESCRIBED.visible, maxX: Infinity, minY: -Infinity };
  withGame([...FIXTURE_PARTS, describedAs(1024, visible)], (game) => {
    expect(readMapSettings(game, withAreas("AN_Nowhere"))?.visible).toEqual(visible);
  });
});

test("a damaged table in the game is corrupt input that names the table", () => {
  const bytes = text(TABLE.replace("tile number", "tiles"));
  const damaged = FIXTURE_PARTS.map((part) =>
    part === tilesPart
      ? { ...part, resources: part.resources.map((resource) => ({ ...resource, bytes })) }
      : part,
  );
  withGame(damaged, (game) => {
    expect(corruptInput(() => readMapSettings(game, fixtureLand))).toMatchObject({
      file: MAP_SETTINGS_TABLE,
      offset: 0,
      reason: "the column tile number is missing",
    });
  });
});
