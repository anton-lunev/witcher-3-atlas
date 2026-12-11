import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { InteriorIndex } from "../../src/data/schema.ts";
import { isMapped, worldToFloor } from "../../src/interiors/model.ts";
import { openGame } from "../../tools/extract/game.ts";
import { createInteriorCollector, interiorTextures } from "../../tools/extract/interiors.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { writeLayer } from "../../tools/fixtures/write-layer.ts";
import {
  corruptInput,
  decodeWebp,
  emptyDir,
  fixtureGame,
  gameWith,
  loadAtlas,
  readJson,
  round,
  text,
} from "./helpers.ts";

const HUT_A = "A0000000-00000000-00000000-00000001";
const HUT_B = "A0000000-00000000-00000000-00000002";
const HOUSE = "B0000000-00000000-00000000-00000001";
const CAVE = "C0000000-00000000-00000000-00000001";
const LOST = "D0000000-00000000-00000000-00000001";
const TUNNEL_1 = "D0000000-00000000-00000000-00000002";
const TUNNEL_2 = "D0000000-00000000-00000000-00000003";
const VAULT = "90000000-00000000-00000000-00000001";
const HUT_FLOOR = "E0000000-00000000-00000000-00000001";
const HOUSE_FLOOR_1 = "E0000000-00000000-00000000-00000002";
const HOUSE_FLOOR_2 = "E0000000-00000000-00000000-00000003";
const TRIGGER = "F0000000-00000000-00000000-000000FF";
const HUTS = "levels/fixture_land/town/huts.w2l";
const HOUSES = "levels/fixture_land/town/house.w2l";
const CAVES = "levels/fixture_land/caves/cave.w2l";
const VAULTS = "levels/fixture_land/quests/fixture_vault.w2l";

const gameRoot = fixtureGame();

/** The sources the collector finds in a game of `files`, in the world folder `fixture_land`. */
const collected = (files: Readonly<Record<string, Uint8Array>>) => {
  const game = gameWith(files);
  try {
    const collector = createInteriorCollector(game);
    scanLayers(game, ["fixture_land"], [collector.visitor]);
    return collector.sources();
  } finally {
    game.close();
  }
};
const TEMPLATE = "fixtures/buildings/shed_interior.w2ent";
const SHED = "levels/fixture_land/town/shed.w2l";
const shedLayer = writeLayer([
  {
    className: "CEntity",
    guid: HUT_A,
    template: TEMPLATE,
    transform: { position: { x: 1, y: 2, z: 3 } },
  },
]);

const run = async (detailRegions: ReadonlyArray<string>) => {
  const out = emptyDir();
  await runExtract({ gameRoot, out, detailRegions });
  const { atlas, manifest, coverage } = loadAtlas(out);
  const regionDir = dirname(join(out, atlas.regions[0]!.manifest));
  return { regionDir, manifest, coverage };
};
const detail = await run(["fixture-land"]);
const index = Schema.decodeUnknownSync(InteriorIndex)(
  readJson(join(detail.regionDir, detail.manifest.files.interiors ?? "missing")),
);
const floors = index.interiors.flatMap((interior) => interior.floors);
const floor = (id: string) => {
  const found = floors.find((candidate) => candidate.id === id);
  if (found === undefined || !isMapped(found)) throw new Error(`no mapped floor ${id}`);
  return found;
};
const pixelsOf = async (path: string) => {
  // `decodeWebp` checks that the picture decodes to four channels.
  const { width, height, rgba } = await decodeWebp(join(detail.regionDir, path));
  const at = (x: number, y: number): Array<number> => [
    ...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
  ];
  return { size: [width, height], at };
};

test("the collector finds the eight interiors, two of them through one template that is read once", () => {
  const game = openGame(gameRoot);
  const collector = createInteriorCollector(game);
  expect(scanLayers(game, ["fixture_land"], [collector.visitor])).toBe(15);
  const sources = collector.sources();
  expect(
    sources.map((source) => [
      source.entity.layer,
      source.entity.chunk,
      source.entity.guid,
      source.fromTemplate,
      source.areas.map((area) => area.index),
    ]),
  ).toEqual([
    [CAVES, 1, CAVE, false, [2]],
    [CAVES, 3, LOST, false, [4]],
    [CAVES, 5, TUNNEL_1, false, [6]],
    [CAVES, 7, TUNNEL_2, false, [8]],
    [VAULTS, 1, VAULT, false, [2]],
    [HOUSES, 1, HOUSE, false, [2, 3]],
    [HUTS, 1, HUT_A, true, [2]],
    [HUTS, 2, HUT_B, true, [2]],
  ]);
  expect(sources[6]!.areas[0]).toBe(sources[7]!.areas[0]);
  expect(sources.every((source) => /^[0-9a-f]{16}$/.test(source.layerHash))).toBe(true);
  expect(sources[0]!.layerHash).toBe(sources[1]!.layerHash);
  const textures = openTextureCache(game.textureCache);
  expect([...interiorTextures(textures).keys()].toSorted()).toEqual([
    "fixture_cave",
    "fixture_house_1",
    "fixture_house_2",
    "fixture_hut",
    "fixture_quest_vault",
    "fixture_tunnel_1",
    "fixture_tunnel_2",
  ]);
  textures.close();
  game.close();
});

test("a template the game does not have gives no source", () => {
  expect(collected({ [SHED]: shedLayer })).toEqual([]);
});

test("a template is parsed only when its bytes contain the area class name", () => {
  // Neither is a resource, so a parse would throw.
  expect(
    collected({ [SHED]: shedLayer, [TEMPLATE]: text("a template without interiors") }),
  ).toEqual([]);
  const error = corruptInput(() =>
    collected({ [SHED]: shedLayer, [TEMPLATE]: text("CR4InteriorAreaComponent, but no resource") }),
  );
  expect(error.file).toBe(TEMPLATE);
});

test("the run writes the fixture's interiors with their floors and entrances", () => {
  expect(detail.manifest.files.interiors).toMatch(/^interiors\.[0-9a-f]{16}\.json$/);
  expect(index.region).toBe("fixture-land");
  expect(
    index.interiors.map((interior) => [
      interior.id,
      interior.kind,
      interior.evidence.footprint,
      interior.source.depotPath,
      interior.source.recordIndex,
    ]),
  ).toEqual([
    [VAULT, "entity", "stored", VAULTS, 1],
    [HUT_A, "component", "computed", HUTS, 1],
    [HUT_B, "component", "computed", HUTS, 2],
    [HOUSE, "component", "stored", HOUSES, 1],
    [CAVE, "entity", "stored", CAVES, 1],
    [LOST, "entity", "stored", CAVES, 3],
    [TUNNEL_1, "entity", "stored", CAVES, 5],
    [TUNNEL_2, "entity", "stored", CAVES, 7],
  ]);
  expect(
    floors.map((each) => [
      each.id,
      each.name,
      each.image?.width,
      each.image?.height,
      each.minZ,
      each.maxZ,
      round(each.centre.x),
      round(each.centre.y),
      round(each.yaw),
      each.metresPerPixel,
      each.level,
    ]),
  ).toEqual([
    [`${VAULT}.${TRIGGER}`, "fixture_quest_vault", 320, 320, 0, 10, 170, -170, 0, 0.125, 0],
    [`${HUT_A}.${HUT_FLOOR}`, "fixture_hut", 64, 48, 10, 13, -179, -80, 0, 0.125, 0],
    [`${HUT_B}.${HUT_FLOOR}`, "fixture_hut", 64, 48, 12, 15, -140, -79, 90, 0.125, 0],
    [`${HOUSE}.${HOUSE_FLOOR_1}`, "fixture_house_1", 48, 48, 20, 22.75, -100, -150, 90, 0.125, 0],
    [`${HOUSE}.${HOUSE_FLOOR_2}`, "fixture_house_2", 64, 64, 23, 26, -100, -150, 90, 0.125, 1],
    [`${CAVE}.${TRIGGER}`, "fixture_cave", 480, 320, -5, 5, -80, -100, 0, 0.125, 0],
    [
      `${LOST}.${TRIGGER}`,
      "fixture_missing",
      undefined,
      undefined,
      0,
      4,
      -180,
      -180,
      0,
      0.125,
      undefined,
    ],
    [`${TUNNEL_1}.${TRIGGER}`, "fixture_tunnel_1", 128, 128, 0, 6, -24, 30, 0, 0.125, 0],
    [`${TUNNEL_2}.${TRIGGER}`, "fixture_tunnel_2", 128, 128, 0, 6, -8, 30, 0, 0.125, 0],
  ]);
  expect(
    index.interiors.flatMap((interior) =>
      interior.entrances.map((entrance) => [
        entrance.featureId,
        entrance.floorId,
        entrance.link,
        entrance.distance,
      ]),
    ),
  ).toEqual([
    ["fixture-land/Entrance/fixture_quest_vault_entrance", `${VAULT}.${TRIGGER}`, "nearest", 5],
    ["fixture-land/Entrance/fixture_house_door", `${HOUSE}.${HOUSE_FLOOR_1}`, "inside", 0],
    ["fixture-land/Entrance/fixture_cave_back", `${CAVE}.${TRIGGER}`, "nearest", 10],
    ["fixture-land/Entrance/fixture_cave_mouth", `${CAVE}.${TRIGGER}`, "inside", 0],
  ]);
  const mouth = worldToFloor(floor(`${CAVE}.${TRIGGER}`), { x: -108, y: -100 });
  expect([round(mouth.u), round(mouth.v)]).toEqual([16, 160]);
});

test("floor pictures are lossless WebP files in one hashed folder, one per picture name", async () => {
  const folders = readdirSync(detail.regionDir).filter((name) => name.startsWith("floors"));
  expect(folders).toHaveLength(1);
  expect(folders[0]).toMatch(/^floors-[0-9a-f]{16}$/);
  expect(readdirSync(join(detail.regionDir, folders[0]!)).toSorted()).toEqual([
    "fixture_cave.webp",
    "fixture_house_1.webp",
    "fixture_house_2.webp",
    "fixture_hut.webp",
    "fixture_quest_vault.webp",
    "fixture_tunnel_1.webp",
    "fixture_tunnel_2.webp",
  ]);
  expect(floor(`${HUT_A}.${HUT_FLOOR}`).image.path).toBe(`${folders[0]}/fixture_hut.webp`);
  expect(floor(`${HUT_B}.${HUT_FLOOR}`).image.path).toBe(`${folders[0]}/fixture_hut.webp`);
  const cave = await pixelsOf(floor(`${CAVE}.${TRIGGER}`).image.path);
  expect(cave.size).toEqual([480, 320]);
  expect([cave.at(0, 0), cave.at(3, 3), cave.at(4, 4), cave.at(240, 160)]).toEqual([
    [0, 0, 0, 0],
    [0, 0, 0, 0],
    [255, 255, 255, 255],
    [255, 255, 255, 255],
  ]);
  const hut = await pixelsOf(floor(`${HUT_A}.${HUT_FLOOR}`).image.path);
  expect([hut.size, hut.at(32, 24)]).toEqual([
    [64, 48],
    [255, 0, 0, 255],
  ]);
});

test("the extractor joins a level of two pieces into one seamless picture and puts the pin inside on its floor", async () => {
  expect(index.levelImages).toEqual([
    {
      interior: TUNNEL_1,
      level: 0,
      image: {
        path: expect.stringMatching(/^plans-[0-9a-f]{16}\/[0-9a-f]{16}\.webp$/),
        width: 256,
        height: 128,
      },
      centre: { x: -16, y: 30 },
      metresPerPixel: 0.125,
    },
  ]);
  const joined = await pixelsOf(index.levelImages?.[0]?.image.path ?? "missing");
  // The west piece's colour, the east piece's, and the east piece's own transparent corner.
  expect([joined.size, joined.at(64, 64), joined.at(192, 64), joined.at(129, 1)]).toEqual([
    [256, 128],
    [255, 255, 0, 255],
    [0, 255, 255, 255],
    [0, 0, 0, 0],
  ]);
  const { features } = readJson(join(detail.regionDir, detail.manifest.files.features)) as {
    readonly features: ReadonlyArray<{ readonly pinType: string; readonly floorId?: string }>;
  };
  expect(
    features.flatMap(({ pinType, floorId }) => (floorId === undefined ? [] : [[pinType, floorId]])),
  ).toEqual([["Whetstone", `${TUNNEL_1}.${TRIGGER}`]]);
});

test("the coverage report counts floors, entrances and pictures, and names what is missing", () => {
  expect(detail.coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([
    {
      family: "interior-entrances",
      found: 5,
      emitted: 4,
      skipped: [{ reason: "farther-than-15-m", count: 1 }],
    },
    {
      family: "interior-entrances",
      region: "fixture-land",
      found: 5,
      emitted: 4,
      skipped: [{ reason: "farther-than-15-m", count: 1 }],
    },
    {
      family: "interior-picture-fits",
      found: 3,
      emitted: 0,
      skipped: [{ reason: "fits", count: 3 }],
    },
    { family: "interior-textures", found: 7, emitted: 7, skipped: [] },
    {
      family: "interiors",
      found: 9,
      emitted: 8,
      skipped: [{ reason: "missing-texture", count: 1 }],
    },
    {
      family: "interiors",
      region: "fixture-land",
      found: 9,
      emitted: 8,
      skipped: [{ reason: "missing-texture", count: 1 }],
    },
  ]);
  const plans = detail.coverage.sources.filter(
    (row) => row.family === "indoor-pins" || row.family === "plan-level-images",
  );
  expect(plans.filter((row) => row.region === "fixture-land")).toEqual([
    { family: "indoor-pins", region: "fixture-land", found: 1, emitted: 1, skipped: [] },
    { family: "plan-level-images", region: "fixture-land", found: 1, emitted: 1, skipped: [] },
  ]);
  expect(detail.coverage.unresolved.filter((row) => row.kind.startsWith("interior"))).toEqual([
    {
      kind: "interior-scale",
      reference: "fixture_land",
      reason:
        "4 floors of plain entities are placed at this world's scale unless their footprints fit another scale or a turn; pictures fitted: 0",
    },
    {
      kind: "interior-texture",
      reference: "fixture_missing",
      reason: "not in the texture cache; floors: 1",
    },
  ]);
});

test("a region that is not a detail region gets no interiors", async () => {
  const plain = await run([]);
  expect("interiors" in plain.manifest.files).toBe(false);
  expect(
    readdirSync(plain.regionDir).filter(
      (name) => name.startsWith("floors") || name.startsWith("interiors"),
    ),
  ).toEqual([]);
  expect(existsSync(join(plain.regionDir, plain.manifest.files.features))).toBe(true);
  expect(plain.coverage.sources.filter((row) => row.family.startsWith("interior"))).toEqual([]);
});
