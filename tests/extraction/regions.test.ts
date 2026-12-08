import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type Game, openGame } from "../../tools/extract/game.ts";
import {
  discoverRegions,
  expansionOf,
  readAreas,
  regionIdFor,
} from "../../tools/extract/regions.ts";
import { writeBundle } from "../../tools/fixtures/write-bundle.ts";
import { type FixtureValue, prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { caught } from "./helpers.ts";

interface Stored {
  readonly bundle: string;
  readonly path: string;
  readonly bytes: Uint8Array;
}
const makeGame = (resources: ReadonlyArray<Stored>): Game => {
  const root = mkdtempSync(join(tmpdir(), "atlas-regions-"));
  const bundles = join(root, "content", "content0", "bundles");
  mkdirSync(bundles, { recursive: true });
  for (const bundle of new Set(resources.map((resource) => resource.bundle))) {
    const entries = resources.filter((resource) => resource.bundle === bundle);
    writeFileSync(
      join(bundles, bundle),
      writeBundle(entries.map(({ path, bytes }) => ({ path, bytes, compression: 0 }))),
    );
  }
  return openGame(root);
};

const stub = (className: string): Uint8Array =>
  writeResource({ chunks: [{ className, properties: [] }] });
const area = (
  areaType: number,
  areaName: string,
  worldPath: string,
  key?: string,
): FixtureValue => ({
  struct: [
    prop("areaType", "Int32", areaType),
    prop("areaName", "CName", areaName),
    prop("worldPath", "String", worldPath),
    ...(key === undefined ? [] : [prop("localisationName", "CName", key)]),
  ],
});
const areaFile = (records: ReadonlyArray<FixtureValue>): Uint8Array =>
  writeResource({
    chunks: [
      {
        className: "CAreaMapPinsResource",
        properties: [prop("mappinsInfo", "array:2,0,SAreaMapPinInfo", records)],
      },
    ],
  });
const mounter = (world: string, pins: string, questPins?: string): Uint8Array =>
  writeResource({
    imports: [
      { path: world, className: "CGameWorld", flags: 4 },
      { path: pins, className: "CEntityMapPinsResource", flags: 4 },
      ...(questPins === undefined
        ? []
        : [{ path: questPins, className: "CQuestMapPinsResource", flags: 4 }]),
    ],
    chunks: [
      {
        className: "CDLCDefinition",
        properties: [prop("mounters", "array:2,0,ptr:IGameplayDLCMounter", [{ chunk: 1 }])],
      },
      {
        className: "CR4MappinsDLCMounter",
        parent: 0,
        properties: [
          prop("worldFilePath", "soft:CWorld", { import: 0 }),
          prop("mappinsFilePath", "soft:CEntityMapPinsResource", { import: 1 }),
          ...(questPins === undefined
            ? []
            : [prop("questMappinsFilePath", "soft:CQuestMapPinsResource", { import: 2 })]),
        ],
      },
    ],
  });
const description = (areaName: string, worldPath: string, key: string): Uint8Array =>
  writeResource({
    chunks: [
      { className: "CDLCDefinition", properties: [] },
      {
        className: "CR4WorldDescriptionDLC",
        parent: 0,
        properties: [
          prop("mapPinInfo", "SAreaMapPinInfo", {
            struct: [
              prop("areaName", "CName", areaName),
              prop("worldPath", "String", worldPath),
              prop("localisationName", "CName", key),
            ],
          }),
        ],
      },
    ],
  });

// Two worlds. alpha has three areas in two folders, base pins and Hearts of Stone pins. beta exists only as an
// expansion, like Toussaint. AN_Ghost points at a world file that is not in the game, like the game's own test level.
const WORLD_AREAS = areaFile([
  area(3, "AN_OneWinter", "levels\\alpha_winter\\alpha.w2w", "map_location_alpha"),
  area(4, "AN_Ghost", "dummy.w2w"),
  area(2, "AN_Two", "levels\\alpha\\alpha.w2w", "map_location_alpha_south"),
  area(1, "AN_One", "levels\\alpha\\alpha.w2w", "map_location_alpha"),
]);
const resources: ReadonlyArray<Stored> = [
  { bundle: "startup.bundle", path: "game/world.w2am", bytes: WORLD_AREAS },
  { bundle: "startup.bundle", path: "levels/alpha/alpha.w2w", bytes: stub("CGameWorld") },
  { bundle: "startup.bundle", path: "levels/alpha_winter/alpha.w2w", bytes: stub("CGameWorld") },
  {
    bundle: "startup.bundle",
    path: "game/hub_pins/alpha.w2em",
    bytes: stub("CEntityMapPinsResource"),
  },
  {
    bundle: "startup.bundle",
    path: "game/hub_pins/alpha.w2qm",
    bytes: stub("CQuestMapPinsResource"),
  },
  {
    bundle: "ep1.bundle",
    path: "dlc/ep1/ep1.reddlc",
    bytes: mounter(
      "levels/alpha/alpha.w2w",
      "dlc/ep1/data/game/hub_pins/alpha.w2em",
      "dlc/ep1/data/game/hub_pins/alpha.w2qm",
    ),
  },
  {
    bundle: "ep1.bundle",
    path: "dlc/ep1/data/game/hub_pins/alpha.w2em",
    bytes: stub("CEntityMapPinsResource"),
  },
  {
    bundle: "ep1.bundle",
    path: "dlc/ep1/data/game/hub_pins/alpha.w2qm",
    bytes: stub("CQuestMapPinsResource"),
  },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/activation_bob.reddlc",
    bytes: description("AN_Beta", "dlc\\bob\\data\\levels\\beta\\beta.w2w", "map_location_beta"),
  },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/bob.reddlc",
    bytes: mounter("dlc/bob/data/levels/beta/beta.w2w", "dlc/bob/data/game/hub_pins/beta.w2em"),
  },
  { bundle: "bob.bundle", path: "dlc/bob/data/levels/beta/beta.w2w", bytes: stub("CGameWorld") },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/data/game/hub_pins/beta.w2em",
    bytes: stub("CEntityMapPinsResource"),
  },
  // A mounter for a world that is not installed.
  {
    bundle: "zz.bundle",
    path: "dlc/zz/zz.reddlc",
    bytes: mounter("levels/gone/gone.w2w", "dlc/zz/pins.w2em"),
  },
];

test("region IDs and expansions follow the fixed rules", () => {
  const worlds = [
    "novigrad",
    "prolog_village",
    "wyzima_castle",
    "bob",
    "skellige",
    "kaer_morhen",
    "island_of_mist",
    "spiral",
    "fixture_land",
  ];
  expect(worlds.map(regionIdFor)).toEqual([
    "velen-novigrad",
    "white-orchard",
    "vizima",
    "toussaint",
    "skellige",
    "kaer-morhen",
    "island-of-mist",
    "spiral",
    "fixture-land",
  ]);
  expect(expansionOf("game/hub_pins/novigrad.w2em")).toBe("base");
  expect(expansionOf("dlc/ep1/data/game/hub_pins/novigrad.w2em")).toBe("hearts-of-stone");
  expect(expansionOf("dlc/bob/data/game/hub_pins/bob.w2em")).toBe("blood-and-wine");
  expect(expansionOf("dlc/dlc10/levels/kaer_morhen/a.w2l")).toBe("base");
});

test("areas come in area order, expansions last, with the missing world marked", () => {
  const game = makeGame(resources);
  expect(readAreas(game)).toEqual([
    {
      areaName: "AN_One",
      worldPath: "levels/alpha/alpha.w2w",
      nameKey: "map_location_alpha",
      source: "game/world.w2am",
      worldFound: true,
    },
    {
      areaName: "AN_Two",
      worldPath: "levels/alpha/alpha.w2w",
      nameKey: "map_location_alpha_south",
      source: "game/world.w2am",
      worldFound: true,
    },
    {
      areaName: "AN_OneWinter",
      worldPath: "levels/alpha_winter/alpha.w2w",
      nameKey: "map_location_alpha",
      source: "game/world.w2am",
      worldFound: true,
    },
    {
      areaName: "AN_Ghost",
      worldPath: "dummy.w2w",
      nameKey: undefined,
      source: "game/world.w2am",
      worldFound: false,
    },
    {
      areaName: "AN_Beta",
      worldPath: "dlc/bob/data/levels/beta/beta.w2w",
      nameKey: "map_location_beta",
      source: "dlc/bob/activation_bob.reddlc",
      worldFound: true,
    },
  ]);
  game.close();
});

test("regions are grouped by world file and carry their pin files", () => {
  const game = makeGame(resources);
  expect(discoverRegions(game)).toEqual([
    {
      id: "alpha",
      gameWorld: "alpha",
      worldDirs: ["alpha", "alpha_winter"],
      areaNames: ["AN_One", "AN_Two", "AN_OneWinter"],
      nameKeys: ["map_location_alpha", "map_location_alpha_south"],
      pinFiles: [
        { depotPath: "dlc/ep1/data/game/hub_pins/alpha.w2em", expansion: "hearts-of-stone" },
        { depotPath: "game/hub_pins/alpha.w2em", expansion: "base" },
      ],
      questPinFiles: ["dlc/ep1/data/game/hub_pins/alpha.w2qm", "game/hub_pins/alpha.w2qm"],
    },
    {
      id: "beta",
      gameWorld: "beta",
      worldDirs: ["beta"],
      areaNames: ["AN_Beta"],
      nameKeys: ["map_location_beta"],
      pinFiles: [
        { depotPath: "dlc/bob/data/game/hub_pins/beta.w2em", expansion: "blood-and-wine" },
      ],
      questPinFiles: [],
    },
  ]);
  game.close();
});

test("a mounter for a world without an area record makes a region with no names", () => {
  const game = makeGame([
    { bundle: "startup.bundle", path: "game/world.w2am", bytes: areaFile([]) },
    {
      bundle: "zz.bundle",
      path: "dlc/zz/zz.reddlc",
      bytes: mounter("dlc/zz/levels/gamma/gamma.w2w", "dlc/zz/pins.w2em"),
    },
    { bundle: "zz.bundle", path: "dlc/zz/levels/gamma/gamma.w2w", bytes: stub("CGameWorld") },
    { bundle: "zz.bundle", path: "dlc/zz/pins.w2em", bytes: stub("CEntityMapPinsResource") },
  ]);
  expect(discoverRegions(game)).toEqual([
    {
      id: "gamma",
      gameWorld: "gamma",
      worldDirs: ["gamma"],
      areaNames: [],
      nameKeys: [],
      pinFiles: [{ depotPath: "dlc/zz/pins.w2em", expansion: "base" }],
      questPinFiles: [],
    },
  ]);
  game.close();
});

test("a game without the area file, and a mounted pin file that is not there, are missing resources", () => {
  const empty = makeGame([
    { bundle: "startup.bundle", path: "levels/alpha/alpha.w2w", bytes: stub("CGameWorld") },
  ]);
  expect(caught(() => discoverRegions(empty))).toMatchObject({
    _tag: "MissingResource",
    depotPath: "game/world.w2am",
  });
  empty.close();
  const broken = makeGame([
    {
      bundle: "startup.bundle",
      path: "game/world.w2am",
      bytes: areaFile([area(1, "AN_One", "levels\\alpha\\alpha.w2w")]),
    },
    { bundle: "startup.bundle", path: "levels/alpha/alpha.w2w", bytes: stub("CGameWorld") },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1.reddlc",
      bytes: mounter("levels/alpha/alpha.w2w", "dlc/ep1/data/game/hub_pins/alpha.w2em"),
    },
  ]);
  expect(caught(() => discoverRegions(broken))).toMatchObject({
    _tag: "MissingResource",
    depotPath: "dlc/ep1/data/game/hub_pins/alpha.w2em",
  });
  broken.close();
});

test("an area record whose name or world path is not a string is corrupt input for its file", () => {
  const game = makeGame([
    {
      bundle: "startup.bundle",
      path: "game/world.w2am",
      bytes: areaFile([
        { struct: [prop("areaName", "Int32", 1), prop("worldPath", "String", "a.w2w")] },
      ]),
    },
  ]);
  expect(caught(() => readAreas(game))).toMatchObject({
    _tag: "CorruptInput",
    file: "game/world.w2am",
    reason: expect.stringContaining("areaName"),
  });
  game.close();
});
