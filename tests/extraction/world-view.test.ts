import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { RegionId, StringId, WorldViewFile } from "../../src/data/schema.ts";
import { type AreaRecord, discoverRegions, readAreas } from "../../tools/extract/regions.ts";
import { parseMovie } from "../../tools/extract/swf.ts";
import {
  UNIVERSE_CLASS,
  buildWorldView,
  hubCamera,
  hubName,
  worldView,
} from "../../tools/extract/world-view.ts";
import {
  FIXTURE_MOVIE,
  FIXTURE_TEXTURE,
  FIXTURE_WORLD_MOVIE,
  pinSymbolsPart,
} from "../../tools/fixtures/pin-symbols.ts";
import { FIXTURE_PARTS } from "../../tools/fixtures/build.ts";
import { writeMovie } from "../../tools/fixtures/write-swf.ts";
import { caught, readJson, sourceRow, withStageContext } from "./helpers.ts";

const movie = parseMovie(writeMovie(FIXTURE_WORLD_MOVIE), 10, "worldmap.redswf");
const sources = { textures: new Map([[FIXTURE_TEXTURE.linkageName, FIXTURE_TEXTURE]]) };
const area = (flashAreaName: string | undefined, worldFound = true): AreaRecord => ({
  areaType: 1,
  areaName: "AN_FixtureLand",
  worldPath: "levels/fixture_land/fixture_land.w2w",
  nameKey: "map_location_fixture_land",
  flashAreaName,
  source: "game/world.w2am",
  worldFound,
});

test("a hub instance names its hub in snake case, except the two the game's script renames", () => {
  expect(
    [
      "mcNoMansLand",
      "mcKaerMorhen",
      "mcPrologVillage",
      "mcWyzima",
      "mcToussaint",
      "mcFixtureLand",
    ].map(hubName),
  ).toEqual([
    "no_mans_land",
    "kaer_morhen",
    "prolog_village",
    "wyzima_castle",
    "bob",
    "fixture_land",
  ]);
  expect([undefined, "hub", "mc"].map(hubName)).toEqual([undefined, undefined, undefined]);
});

test("the backdrop is the external image placed by its ID, and the hub joins its area's region", () => {
  const model = worldView(movie, sources, [area("other"), area("fixture_land")]);
  expect(model.omitted).toEqual([]);
  // 8 pixels of 20 twips at 100 times, from (-8000, -8000) twips.
  expect(model.backdrop.viewBox).toEqual([-8000, -8000, 16000, 16000]);
  expect(model.backdrop.layers).toEqual([
    expect.objectContaining({ _tag: "Image", width: 8, height: 8, smooth: true }),
  ]);
  expect(model.edge.layers).toEqual([expect.objectContaining({ _tag: "Image", width: 4 })]);
  expect(
    model.hubs.map(({ hub, region, nameKey, label }) => ({ hub, region, nameKey, label })),
  ).toEqual([
    {
      hub: "fixture_land",
      region: "fixture-land",
      nameKey: "map_location_fixture_land",
      // The field's bounds inside its 2 px gutter, at the hub's and the label's placements.
      label: { box: [-58, 32, 196, 36], align: "left", size: 26 },
    },
  ]);
});

test("the icon is drawn at its inactive frame, and the active frame is left to the page's CSS", () => {
  const [hub] = worldView(movie, sources, [area("fixture_land")]).hubs;
  const colours = (layers: unknown): Array<string> =>
    [...JSON.stringify(layers).matchAll(/"colour":"(#[0-9a-f]{6})"/g)].map(
      (match) => match[1] ?? "",
    );
  // The game's inactive frame multiplies the colour by 179/256; the drop shadow is the same.
  expect(colours(hub?.rest.layers)).toEqual(["#161210", "#b2b2b2"]);
  expect(hub).not.toHaveProperty("hover");
});

test("a hub whose world is not in the build is left out", () => {
  const model = worldView(movie, sources, [area("fixture_land", false), area(undefined)]);
  expect(model.hubs).toEqual([]);
  expect(model.omitted).toEqual(["fixture_land"]);
});

test("a hub the game opens at a set place gets that place as the region page's camera", () => {
  // Velen in build 5.0: the novigrad row (8625 m, 1024 px, maxzoom 8.6), position (-300, -100).
  const settings = { worldSize: 8625, mapTextureSize: 1024 };
  expect(hubCamera([-300, -100], settings, 8.6)).toEqual({ x: 1263.4, y: -421.1, res: 0.49 });
  expect(hubCamera([-150, 450], settings, 8.6)).toEqual({ x: 631.7, y: 1895.1, res: 0.49 });
});

test("a movie without the universe map has no world view", () => {
  const plain = parseMovie(writeMovie(FIXTURE_MOVIE), 10, "worldmap.redswf");
  expect(caught(() => worldView(plain, sources, []))).toMatchObject({
    _tag: "WorldViewMissing",
    reason: `no class ${UNIVERSE_CLASS}`,
  });
});

// The fixture movie's label field, with its alignment set.
const alignedMovie = (align: number) =>
  parseMovie(
    writeMovie({
      ...FIXTURE_WORLD_MOVIE,
      characters: FIXTURE_WORLD_MOVIE.characters.map((character) =>
        character.kind === "editText" && character.id === 34 ? { ...character, align } : character,
      ),
    }),
    10,
    "worldmap.redswf",
  );

test("a right-aligned label keeps its alignment; centred and justified labels are no world view", () => {
  const [hub] = worldView(alignedMovie(1), sources, [area("fixture_land")]).hubs;
  expect(hub?.label).toEqual({ box: [-58, 32, 196, 36], align: "right", size: 26 });
  for (const align of [2, 3]) {
    expect(
      caught(() => worldView(alignedMovie(align), sources, [area("fixture_land")])),
    ).toMatchObject({
      _tag: "WorldViewMissing",
      reason: `fixture_land label has alignment ${align}, not left or right`,
    });
  }
});

test("the stage writes the pictures and the index, with the hub's name, totals and coverage row", async () => {
  const fixtureLand = Schema.decodeSync(StringId)("9000000");
  await withStageContext({}, async (context) => {
    const written = await buildWorldView(
      {
        ...context,
        useKey: (key) => (key === "map_location_fixture_land" ? fixtureLand : undefined),
      },
      readAreas(context.game),
      discoverRegions(context.game),
      new Map([[Schema.decodeSync(RegionId)("fixture-land"), { places: 3, quests: 2 }]]),
    );
    expect(written).toMatch(/^world-view\.[0-9a-f]{16}\.json$/);
    const file = Schema.decodeUnknownSync(WorldViewFile)(
      readJson(join(context.dataDir, written ?? "")),
    );
    expect(file.hubs.map(({ hub, region, nameStringId }) => [hub, region, nameStringId])).toEqual([
      ["fixture_land", "fixture-land", "9000000"],
    ]);
    expect(file.backdrop.files[0]).toMatch(/^data\/ui\/world-backdrop\.[0-9a-f]{16}\.webp$/);
    expect(new Set(file.backdrop.files).size).toBe(1);
    expect(file.backdrop.box).toEqual([-400, -400, 800, 800]);
    expect(file.view).toEqual(file.hubs[0]?.rest.box);
    expect(file.hubs[0]).not.toHaveProperty("hover");
    expect(file.hubs[0]?.totals).toEqual({ places: 3, quests: 2 });
    expect(sourceRow(context.coverage.build("0.0.0.1"), "world-view-hubs", undefined)).toEqual({
      family: "world-view-hubs",
      found: 1,
      emitted: 1,
      skipped: [],
    });
  });
});

test("a game without the world map movie gets the region list, with an unresolved row", async () => {
  await withStageContext(
    {},
    async (context) => {
      expect(await buildWorldView(context, [], [])).toBeUndefined();
      expect(context.coverage.build("0.0.0.1").unresolved).toEqual([
        expect.objectContaining({ kind: "world-view" }),
      ]);
    },
    FIXTURE_PARTS.filter((part) => part !== pinSymbolsPart),
  );
});
