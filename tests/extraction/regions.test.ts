import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { type Game, gamePaths, openGame } from "../../tools/extract/game.ts";
import { PINS_CLASS } from "../../tools/extract/pins.ts";
import {
  AREAS_FILE,
  discoverRegions,
  expansionOf,
  readAreas,
  regionIdFor,
} from "../../tools/extract/regions.ts";
import {
  QUEST_PINS_CLASS,
  WORLD_CLASS,
  areaFile,
  areaRecord,
  emptyResource,
  pinsMounter,
  worldDescription,
} from "../../tools/fixtures/regions.ts";
import { writeBundle } from "../../tools/fixtures/write-bundle.ts";
import { prop } from "../../tools/fixtures/write-resource.ts";
import { caught, tempDir } from "./helpers.ts";

interface Stored {
  readonly bundle: string;
  readonly path: string;
  readonly bytes: Uint8Array;
}
const makeGame = (resources: ReadonlyArray<Stored>): Game => {
  const root = tempDir("atlas-regions-");
  const { bundles } = gamePaths(root);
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

// Two worlds. alpha has three areas in two folders, base pins and Hearts of Stone pins. beta exists only as an
// expansion, like Toussaint. AN_Ghost points at a world file that is not in the game, like the game's own test level.
const WORLD_AREAS = areaFile([
  areaRecord(3, "AN_OneWinter", "levels\\alpha_winter\\alpha.w2w", "map_location_alpha"),
  areaRecord(4, "AN_Ghost", "dummy.w2w"),
  areaRecord(2, "AN_Two", "levels\\alpha\\alpha.w2w", "map_location_alpha_south"),
  areaRecord(1, "AN_One", "levels\\alpha\\alpha.w2w", "map_location_alpha"),
]);
const resources: ReadonlyArray<Stored> = [
  { bundle: "startup.bundle", path: AREAS_FILE, bytes: WORLD_AREAS },
  { bundle: "startup.bundle", path: "levels/alpha/alpha.w2w", bytes: emptyResource(WORLD_CLASS) },
  {
    bundle: "startup.bundle",
    path: "levels/alpha_winter/alpha.w2w",
    bytes: emptyResource(WORLD_CLASS),
  },
  {
    bundle: "startup.bundle",
    path: "game/hub_pins/alpha.w2em",
    bytes: emptyResource(PINS_CLASS),
  },
  {
    bundle: "startup.bundle",
    path: "game/hub_pins/alpha.w2qm",
    bytes: emptyResource(QUEST_PINS_CLASS),
  },
  {
    bundle: "ep1.bundle",
    path: "dlc/ep1/ep1.reddlc",
    bytes: pinsMounter(
      "levels/alpha/alpha.w2w",
      "dlc/ep1/data/game/hub_pins/alpha.w2em",
      "dlc/ep1/data/game/hub_pins/alpha.w2qm",
    ),
  },
  {
    bundle: "ep1.bundle",
    path: "dlc/ep1/data/game/hub_pins/alpha.w2em",
    bytes: emptyResource(PINS_CLASS),
  },
  {
    bundle: "ep1.bundle",
    path: "dlc/ep1/data/game/hub_pins/alpha.w2qm",
    bytes: emptyResource(QUEST_PINS_CLASS),
  },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/activation_bob.reddlc",
    bytes: worldDescription(
      "AN_Beta",
      "dlc\\bob\\data\\levels\\beta\\beta.w2w",
      "map_location_beta",
    ),
  },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/bob.reddlc",
    bytes: pinsMounter("dlc/bob/data/levels/beta/beta.w2w", "dlc/bob/data/game/hub_pins/beta.w2em"),
  },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/data/levels/beta/beta.w2w",
    bytes: emptyResource(WORLD_CLASS),
  },
  {
    bundle: "bob.bundle",
    path: "dlc/bob/data/game/hub_pins/beta.w2em",
    bytes: emptyResource(PINS_CLASS),
  },
  // A mounter for a world that is not installed.
  {
    bundle: "zz.bundle",
    path: "dlc/zz/zz.reddlc",
    bytes: pinsMounter("levels/gone/gone.w2w", "dlc/zz/pins.w2em"),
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
    { bundle: "startup.bundle", path: AREAS_FILE, bytes: areaFile([]) },
    {
      bundle: "zz.bundle",
      path: "dlc/zz/zz.reddlc",
      bytes: pinsMounter("dlc/zz/levels/gamma/gamma.w2w", "dlc/zz/pins.w2em"),
    },
    {
      bundle: "zz.bundle",
      path: "dlc/zz/levels/gamma/gamma.w2w",
      bytes: emptyResource(WORLD_CLASS),
    },
    {
      bundle: "zz.bundle",
      path: "dlc/zz/pins.w2em",
      bytes: emptyResource(PINS_CLASS),
    },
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
    {
      bundle: "startup.bundle",
      path: "levels/alpha/alpha.w2w",
      bytes: emptyResource(WORLD_CLASS),
    },
  ]);
  expect(caught(() => discoverRegions(empty))).toMatchObject({
    _tag: "MissingResource",
    depotPath: "game/world.w2am",
  });
  empty.close();
  const broken = makeGame([
    {
      bundle: "startup.bundle",
      path: AREAS_FILE,
      bytes: areaFile([areaRecord(1, "AN_One", "levels\\alpha\\alpha.w2w")]),
    },
    {
      bundle: "startup.bundle",
      path: "levels/alpha/alpha.w2w",
      bytes: emptyResource(WORLD_CLASS),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1.reddlc",
      bytes: pinsMounter("levels/alpha/alpha.w2w", "dlc/ep1/data/game/hub_pins/alpha.w2em"),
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
      path: AREAS_FILE,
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

/** A game with one world file for each of `worlds`, every one named by an area record of the base game's area list. */
const gameWithWorlds = (worlds: ReadonlyArray<string>): Game =>
  makeGame([
    {
      bundle: "startup.bundle",
      path: AREAS_FILE,
      bytes: areaFile(
        worlds.map((world, index) =>
          areaRecord(index, `AN_${index}`, `levels\\${world}\\${world}.w2w`),
        ),
      ),
    },
    ...worlds.map((world) => ({
      bundle: "startup.bundle",
      path: `levels/${world}/${world}.w2w`,
      bytes: emptyResource(WORLD_CLASS),
    })),
  ]);

test("a world whose region ID is not lower-case words joined by single hyphens is corrupt input", () => {
  for (const [world, id] of [
    ["Alpha", "Alpha"],
    ["a__b", "a--b"],
    ["_a", "-a"],
    ["a.b", "a.b"],
  ]) {
    const game = gameWithWorlds([world ?? ""]);
    expect(caught(() => discoverRegions(game))).toMatchObject({
      _tag: "CorruptInput",
      file: AREAS_FILE,
      offset: 0,
      reason: `the world ${world} gets the region ID ${id}, which is not lower-case letters and digits joined by single hyphens`,
    });
    game.close();
  }
});

test("two worlds that get the same region ID are corrupt input naming both", () => {
  const game = gameWithWorlds(["novigrad", "velen_novigrad"]);
  expect(caught(() => discoverRegions(game))).toMatchObject({
    _tag: "CorruptInput",
    file: AREAS_FILE,
    offset: 0,
    reason: "the worlds novigrad and velen_novigrad both get the region ID velen-novigrad",
  });
  game.close();
});

test("a world reached only through a mounter is named by the mounter's file", () => {
  const game = makeGame([
    { bundle: "startup.bundle", path: AREAS_FILE, bytes: areaFile([]) },
    {
      bundle: "zz.bundle",
      path: "dlc/zz/zz.reddlc",
      bytes: pinsMounter("dlc/zz/levels/Gamma/Gamma.w2w", "dlc/zz/pins.w2em"),
    },
    {
      bundle: "zz.bundle",
      path: "dlc/zz/levels/Gamma/Gamma.w2w",
      bytes: emptyResource(WORLD_CLASS),
    },
    { bundle: "zz.bundle", path: "dlc/zz/pins.w2em", bytes: emptyResource(PINS_CLASS) },
  ]);
  expect(caught(() => discoverRegions(game))).toMatchObject({
    _tag: "CorruptInput",
    file: "dlc/zz/zz.reddlc",
    reason: expect.stringContaining("Gamma"),
  });
  game.close();
});

test("two mounters naming the same pin file list it once", () => {
  const game = makeGame([
    {
      bundle: "startup.bundle",
      path: AREAS_FILE,
      bytes: areaFile([areaRecord(1, "AN_One", "levels\\alpha\\alpha.w2w")]),
    },
    {
      bundle: "startup.bundle",
      path: "levels/alpha/alpha.w2w",
      bytes: emptyResource(WORLD_CLASS),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1.reddlc",
      bytes: pinsMounter("levels/alpha/alpha.w2w", "dlc/ep1/data/game/hub_pins/alpha.w2em"),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1_again.reddlc",
      bytes: pinsMounter("levels/alpha/alpha.w2w", "dlc/ep1/data/game/hub_pins/alpha.w2em"),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/data/game/hub_pins/alpha.w2em",
      bytes: emptyResource(PINS_CLASS),
    },
  ]);
  expect(discoverRegions(game).map((region) => region.pinFiles)).toEqual([
    [{ depotPath: "dlc/ep1/data/game/hub_pins/alpha.w2em", expansion: "hearts-of-stone" }],
  ]);
  game.close();
});

test("a mounted quest pin file that is not there is a missing resource", () => {
  const game = makeGame([
    {
      bundle: "startup.bundle",
      path: AREAS_FILE,
      bytes: areaFile([areaRecord(1, "AN_One", "levels\\alpha\\alpha.w2w")]),
    },
    {
      bundle: "startup.bundle",
      path: "levels/alpha/alpha.w2w",
      bytes: emptyResource(WORLD_CLASS),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/ep1.reddlc",
      bytes: pinsMounter(
        "levels/alpha/alpha.w2w",
        "dlc/ep1/data/game/hub_pins/alpha.w2em",
        "dlc/ep1/data/game/hub_pins/alpha.w2qm",
      ),
    },
    {
      bundle: "ep1.bundle",
      path: "dlc/ep1/data/game/hub_pins/alpha.w2em",
      bytes: emptyResource(PINS_CLASS),
    },
  ]);
  expect(caught(() => discoverRegions(game))).toMatchObject({
    _tag: "MissingResource",
    depotPath: "dlc/ep1/data/game/hub_pins/alpha.w2qm",
  });
  game.close();
});

test("an area record without an area type sorts as area type 0", () => {
  const game = makeGame([
    {
      bundle: "startup.bundle",
      path: AREAS_FILE,
      bytes: areaFile([
        areaRecord(1, "AN_One", "a.w2w"),
        {
          struct: [prop("areaName", "CName", "AN_Untyped"), prop("worldPath", "String", "b.w2w")],
        },
        areaRecord(0, "AN_Zero", "c.w2w"),
      ]),
    },
  ]);
  expect(readAreas(game).map((area) => area.areaName)).toEqual(["AN_Untyped", "AN_Zero", "AN_One"]);
  game.close();
});
