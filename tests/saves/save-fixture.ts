// A stored save source with a position and an inventory, written to IndexedDB before the app opens.
import { Effect, Schema } from "effect";
import { delMany } from "idb-keyval";
import { AtlasEntry, PlaythroughId, RegionId, SaveSnapshot } from "../../src/data/schema.ts";
import type { SaveSource } from "../../src/saves/progress.ts";
import {
  IMPORTED_SAVES_KEY,
  SAVE_SOURCE_KEY,
  writeSaveSource,
} from "../../src/saves/save-store.ts";
import { atlasBuildOf } from "../../src/state/progress-model.ts";
import { CATALOG_FILES } from "../agent/fixture.ts";
import { layerOf, manifestOf, type serve, urlOf } from "../browser.ts";

export const holdFile = (served: ReturnType<typeof serve>, path: string) => {
  let resolve: (response: Response) => void = () => {};
  const promise = new Promise<Response>((answer) => {
    resolve = answer;
  });
  const respond = served.getMockImplementation()!;
  served.mockImplementation((input, init) =>
    urlOf(input).endsWith(path) ? promise : respond(input, init),
  );
  return resolve;
};

export const PLAYER = { x: 40, y: -20, z: 3, yaw: 90 };
export const CATALOG = "data/items/catalog.4444444444444444.json";
const OTHER_MANIFEST = "data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";

const atlas = CATALOG_FILES["/atlas.json"] as Record<string, unknown> & {
  readonly regions: ReadonlyArray<object>;
};

// A crafted armour no loot table gives, a nameless scabbard the game never lists, and a root the
// catalogue files as an alchemy ingredient.
const catalog = {
  items: [
    { id: "fixture_sword", nameStringId: "9000702", category: "steelsword", quality: 4 },
    { id: "fixture_armor", nameStringId: "9000710", category: "armor", quality: 5 },
    { id: "fixture_coin", nameStringId: "9000704", category: "misc" },
    { id: "fixture_root", nameStringId: "9000700", category: "alchemy_ingredient" },
    { id: "fixture_scabbard", category: "misc" },
  ],
  quests: [],
};

export const SAVE_FILES: Readonly<Record<string, unknown>> = {
  ...CATALOG_FILES,
  "/atlas.json": {
    ...atlas,
    itemCatalog: CATALOG,
    regions: [
      ...atlas.regions,
      { id: "other-land", manifest: OTHER_MANIFEST, nameStringIds: ["9000990"] },
    ],
  },
  [`/${CATALOG}`]: catalog,
  [`/${OTHER_MANIFEST}`]: manifestOf("other-land", [
    { ...layerOf("regional"), resolutions: [1, 0.5] },
  ]),
  "/data/regions/other-land/features.0000000000000000.json": {
    region: "other-land",
    features: [],
  },
  [STRINGS]: {
    ...(CATALOG_FILES[STRINGS] as object),
    strings: {
      ...(CATALOG_FILES[STRINGS] as { strings: object }).strings,
      "9000710": "Fixture Armour",
      "9000990": "Other Land",
    },
  },
};

const ATLAS_BUILD = atlasBuildOf(Schema.decodeUnknownSync(AtlasEntry)(SAVE_FILES["/atlas.json"]));

export const snapshot = Schema.decodeSync(SaveSnapshot)({
  saveVersion: 68,
  playthrough: "0123456789abcdef",
  world: "levels/fixture/fixture.w2w",
  player: PLAYER,
  known: [],
  discovered: [],
  disabled: [],
  journal: [],
  opened: [],
  gwent: [],
  inventory: {
    items: [
      { item: "fixture_sword", quantity: 1 },
      { item: "fixture_armor", quantity: 1 },
      { item: "fixture_coin", quantity: 5 },
      { item: "fixture_coin", quantity: 3 },
      { item: "fixture_scabbard", quantity: 1 },
      { item: "mystery_thing", quantity: 2 },
    ],
    equipped: [
      { slot: "steelSword", item: "fixture_sword", abilities: [] },
      { slot: "armor", item: "fixture_armor", abilities: [] },
      { slot: "horseSaddle", item: "mystery_saddle", abilities: [] },
    ],
    stash: [{ item: "fixture_root", quantity: 4 }],
  },
});

export const saveSource = (overrides: Partial<SaveSource> = {}): SaveSource => ({
  version: 1,
  atlasBuild: ATLAS_BUILD,
  label: {
    file: "QuickSave_1.sav",
    size: 10,
    modified: 1,
    kind: "quick",
    playthrough: Schema.decodeSync(PlaythroughId)("0123456789abcdef"),
    saveVersion: 68,
  },
  syncedAt: 1,
  snapshot,
  entries: {},
  unmatched: { quests: 0, objectives: 0, pins: 0, containers: 0 },
  player: { region: Schema.decodeSync(RegionId)("fixture-land"), ...PLAYER },
  knownTags: [],
  journalQuests: [],
  ...overrides,
});

export const storeSave = (source: SaveSource = saveSource()): Promise<void> =>
  Effect.runPromise(writeSaveSource(source));

// Only the keys these tests write: browser test files share one origin, and the folder tests keep
// their directory handle in the same store.
export const clearSaves = (): Promise<void> => delMany([SAVE_SOURCE_KEY, IMPORTED_SAVES_KEY]);
