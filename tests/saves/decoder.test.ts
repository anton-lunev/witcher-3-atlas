import { Schema } from "effect";
import { describe, expect, test, vi } from "vitest";
import {
  EquipmentSlot,
  SaveSnapshot,
  CorruptSave,
  type SavePart,
  type SaveDecodeResult,
} from "../../src/data/schema.ts";
import { NEWEST_KNOWN, decodeSave } from "../../src/saves/decode.ts";
import { SaveReader } from "../../src/saves/formats/reader.ts";
import {
  readBody,
  SAVE_HEADER_SIZE,
  SAVE_LIST_LIMIT,
  SAVE_NAME_LIMIT,
  SAVE_ROOT_LIMIT,
  SAVE_VARIABLE_LIMIT,
} from "../../src/saves/formats/sav3.ts";
import {
  type SaveFault,
  type SaveSpec,
  fixtureSaves,
  writeBody,
  writeContainer,
  writeSave,
} from "../../tools/fixtures/save.ts";

const GROUP = "1A2B3C4D-00000001-00000002-00000003";
const QUEST = "51E57000-00000001-00000002-00000003";
const OBJECTIVE = "0B1EC700-00000001-00000002-00000003";
const FAILED = "FA11ED00-00000001-00000002-00000003";

const SPEC = {
  saveVersion: 68,
  gameVersion: 29,
  resourceVersion: 164,
  playthrough: "6a7951290000aaaa",
  world: "levels\\novigrad\\novigrad.w2w",
  player: { x: 2510.5, y: 2418.75, z: 3.5, yaw: 35.5, level: 20 },
  journal: [
    { path: [GROUP], status: "JS_Inactive" },
    { path: [GROUP, QUEST], status: "JS_Active" },
    { path: [GROUP, QUEST, OBJECTIVE], status: "JS_Success" },
    { path: [GROUP, QUEST, FAILED], status: "JS_Failed" },
  ],
  known: ["mp_camp_1", "mp_nest_2"],
  discovered: ["mp_signpost_3", "mp_camp_1"],
  disabled: ["mp_camp_1"],
  opened: [
    { guid: "C0FFEE00-00000001-00000002-00000003", dynamic: false },
    { guid: "D1A0BC00-00000001-00000002-00000003", dynamic: true },
    { guid: "C0FFEE01-00000001-00000002-00000003", dynamic: false },
  ],
  cards: [
    [12, 2],
    [140, 1],
  ],
  leaderCards: [[1001, 1]],
  trackedQuest: QUEST,
  inventory: {
    items: [
      {
        name: "Viper silver sword",
        quantity: 1,
        uid: 4,
        tags: ["silversword"],
        abilities: ["edge_1", "edge_2"],
        runes: ["Rune of fire"],
      },
      { name: "Crossbow bolts", quantity: 40, uid: 9, tags: [], abilities: [], runes: [] },
      { name: "Swallow 2", quantity: 3, uid: 11, tags: ["Potion"], abilities: [], runes: [] },
      { name: "Crowns", quantity: 1210, uid: 12, tags: [], abilities: [], runes: [] },
      { name: "Crossbow bolts", quantity: 12, uid: 13, tags: [], abilities: [], runes: [] },
    ],
    // EES_SilverSword, EES_Potion1 and EES_Bolt.
    slots: [
      [1, 4],
      [14, 11],
      [17, 9],
    ],
  },
  horse: {
    items: [
      { name: "Horse blinders", quantity: 1, uid: 2, tags: [], abilities: [], runes: [] },
      { name: "Beast oil", quantity: 1, uid: 3, tags: [], abilities: [], runes: [] },
    ],
    // EES_HorseBlinders.
    slots: [[26, 2]],
  },
  padding: 0,
  fault: { _tag: "None" },
} as const satisfies SaveSpec;

const SNAPSHOT = {
  saveVersion: 68,
  playthrough: "6a7951290000aaaa",
  world: "levels/novigrad/novigrad.w2w",
  player: { x: 2510.5, y: 2418.75, z: 3.5, yaw: 35.5, level: 20 },
  known: ["mp_camp_1", "mp_nest_2"],
  discovered: ["mp_signpost_3", "mp_camp_1"],
  disabled: ["mp_camp_1"],
  journal: [
    { guid: GROUP, status: "inactive" },
    { guid: QUEST, parent: GROUP, status: "active" },
    { guid: OBJECTIVE, parent: QUEST, status: "success" },
    { guid: FAILED, parent: QUEST, status: "failed" },
  ],
  opened: ["C0FFEE00-00000001-00000002-00000003", "C0FFEE01-00000001-00000002-00000003"],
  gwent: [
    [12, 2],
    [140, 1],
    [1001, 1],
  ],
  trackedQuest: QUEST,
  inventory: {
    items: [
      { item: "Viper silver sword", quantity: 1 },
      { item: "Crossbow bolts", quantity: 40 },
      { item: "Swallow 2", quantity: 3 },
      { item: "Crowns", quantity: 1210 },
      { item: "Crossbow bolts", quantity: 12 },
    ],
    equipped: [
      {
        slot: "silverSword",
        item: "Viper silver sword",
        seed: 0x1234,
        abilities: [
          ["edge_1", 1],
          ["edge_2", 1],
        ],
      },
      { slot: "potion1", item: "Swallow 2", seed: 0x1234, abilities: [] },
      { slot: "bolt", item: "Crossbow bolts", seed: 0x1234, abilities: [] },
      { slot: "horseBlinders", item: "Horse blinders", seed: 0x1234, abilities: [] },
    ],
    stash: [{ item: "Beast oil", quantity: 1 }],
  },
};

const corrupt = (result: SaveDecodeResult): CorruptSave => {
  if (result._tag !== "Corrupt") throw new Error(`expected Corrupt, got ${result._tag}`);
  return result.error;
};

const decode = (overrides: Partial<SaveSpec>) => decodeSave(writeSave({ ...SPEC, ...overrides }));

const parts = [
  ["player", { _tag: "PlayerRotation" }, ["player"]],
  ["player", { _tag: "ManagerType" }, ["player"]],
  ["player", { _tag: "ManagerTypeIndex" }, ["player"]],
  ["player", { _tag: "LevelType" }, ["player"]],
  ["player", { _tag: "LevelSize" }, ["player"]],
  ["player", { _tag: "LevelTrailer" }, ["player"]],
  ["mapPins", { _tag: "ListSize", list: "disabled", size: 0 }, ["known", "discovered", "disabled"]],
  ["journal", { _tag: "ListSize", list: "journal", size: 1 }, ["journal"]],
  ["trackedQuest", { _tag: "TrackedGuid" }, ["trackedQuest"]],
  ["containers", { _tag: "ContainerCount", count: 1 }, ["opened"]],
  ["gwent", { _tag: "ListSize", list: "leaders", size: 0 }, ["gwent"]],
  ["recipes", { _tag: "RecipeType" }, ["knownRecipes"]],
  ["recipes", { _tag: "RecipeTypeIndex" }, ["knownRecipes"]],
  ["inventory", { _tag: "SlotsTypeIndex" }, ["inventory"]],
  ["inventory", { _tag: "SlotsOverrun" }, ["inventory"]],
  ["inventory", { _tag: "ItemTrailer" }, ["inventory"]],
  ["inventory", { _tag: "HorseHeader" }, ["inventory"]],
  ["inventory", { _tag: "HorseType" }, ["inventory"]],
  ["inventory", { _tag: "HorseSize" }, ["inventory"]],
  ["inventory", { _tag: "SlotType" }, ["inventory"]],
  ["inventory", { _tag: "SlotSize" }, ["inventory"]],
  ["facts", { _tag: "FactsTrailer" }, ["facts"]],
] as const satisfies ReadonlyArray<
  readonly [SavePart, SaveFault, ReadonlyArray<keyof SaveSnapshot>]
>;

describe.each([64, 66, 68])("part isolation in version %i", (saveVersion) => {
  const spec = {
    saveVersion,
    alchemyRecipes: ["Fixture tonic"],
    craftingSchematics: ["Fixture armor"],
    facts: [{ name: "opened", entries: 1 }],
  };
  test.each(parts.filter(([part]) => part !== "facts" || saveVersion !== 64))(
    "a fault in %s (%j) leaves every other part intact",
    (part, fault, fields) => {
      const clean = decode(spec);
      if (clean._tag !== "Decoded") throw new Error(clean._tag);
      const expected = { ...clean.snapshot };
      for (const key of fields) {
        expect(expected).toHaveProperty(key);
        Reflect.deleteProperty(expected, key);
      }
      const unread = [{ part, reason: "damaged" }];
      const result = decode({ ...spec, fault });
      expect(result).toStrictEqual({ _tag: "Decoded", snapshot: { ...expected, unread } });
      expect(result._tag === "Decoded" && Schema.is(SaveSnapshot)(result.snapshot)).toBe(true);
      expect(Schema.is(SaveSnapshot)({ ...clean.snapshot, unread })).toBe(false);
    },
  );

  test("unknown entries in Geralt's store, the level manager and the horse leave the snapshot intact", () => {
    const clean = decode(spec);
    expect(clean).toMatchObject({
      _tag: "Decoded",
      snapshot: {
        player: SNAPSHOT.player,
        inventory: SNAPSHOT.inventory,
        knownRecipes: [...spec.alchemyRecipes, ...spec.craftingSchematics],
      },
    });
    expect(decode({ ...spec, extraFields: true })).toStrictEqual(clean);
    expect(decode({ ...spec, splitProperties: true })).toStrictEqual(clean);
    expect(decode({ ...spec, inlineProperties: true })).toStrictEqual(clean);
  });

  test("an invalid type index on a top-level recipe leaves the inventory intact", () => {
    const result = decode({ ...spec, inlineProperties: true, fault: { _tag: "RecipeTypeIndex" } });
    expect(result).toMatchObject({
      _tag: "Decoded",
      snapshot: { inventory: SNAPSHOT.inventory, unread: [{ part: "recipes", reason: "damaged" }] },
    });
  });

  test("a record overrun after the only recipe list keeps it when the other name is absent", () => {
    const result = decode({
      saveVersion,
      alchemyRecipes: spec.alchemyRecipes,
      horse: undefined,
      fault: { _tag: "SlotsOverrun" },
    });
    expect(result).toMatchObject({
      _tag: "Decoded",
      snapshot: {
        knownRecipes: spec.alchemyRecipes,
        unread: [{ part: "inventory", reason: "damaged" }],
      },
    });
  });

  test.each(["player", "horse"] as const)(
    "an empty store before the %s store is skipped",
    (before) => {
      const version =
        saveVersion === 64 ? { ...spec, gameVersion: 18, resourceVersion: 163 } : spec;
      const clean = decode(version);
      expect(clean).toMatchObject({
        _tag: "Decoded",
        snapshot: {
          player: SNAPSHOT.player,
          inventory: SNAPSHOT.inventory,
          knownRecipes: [...spec.alchemyRecipes, ...spec.craftingSchematics],
        },
      });
      expect(
        decode({ ...version, extraStore: { before, payload: new Uint8Array(0) } }),
      ).toStrictEqual(clean);
    },
  );
});

test("missing universe loses only the parts that depend on it", () => {
  const { player: _, inventory: __, ...rest } = SNAPSHOT;
  expect(
    decode({ fault: { _tag: "NoUniverse" }, alchemyRecipes: ["Fixture tonic"] }),
  ).toStrictEqual({
    _tag: "Decoded",
    snapshot: {
      ...rest,
      unread: ["player", "recipes", "inventory"].map((part) => ({ part, reason: "damaged" })),
    },
  });
});

test("old snapshots need no unread list, but missing required parts must be listed", () => {
  expect(Schema.decodeUnknownSync(SaveSnapshot)(SNAPSHOT)).toStrictEqual(SNAPSHOT);
  expect(
    Schema.is(SaveSnapshot)({
      ...SNAPSHOT,
      saveVersion: 64,
      unread: [{ part: "facts", reason: "damaged" }],
    }),
  ).toBe(false);
  const { known: _, ...partial } = SNAPSHOT;
  expect(Schema.is(SaveSnapshot)(partial)).toBe(false);
  expect(
    Schema.is(SaveSnapshot)({ ...partial, unread: [{ part: "mapPins", reason: "damaged" }] }),
  ).toBe(false);
});

test("a truncated part still fails the entire save and defects escape", () => {
  const floats = vi.spyOn(SaveReader.prototype, "f32");
  try {
    const error = new CorruptSave({ reason: "short read", offset: 4000, truncated: true });
    floats.mockImplementationOnce(() => {
      throw error;
    });
    expect(corrupt(decode({ gameVersion: 30 }))).toBe(error);
    const defect = new Error("broken reader");
    floats.mockImplementationOnce(() => {
      throw defect;
    });
    expect(() => decode({})).toThrow(defect);
  } finally {
    floats.mockRestore();
  }
});

const damagedFacts = {
  _tag: "Decoded",
  snapshot: { ...SNAPSHOT, unread: [{ part: "facts", reason: "damaged" }] },
};

const patched = (at: number, value: number): Uint8Array => {
  const bytes = writeSave(SPEC);
  new DataView(bytes.buffer).setUint32(at, value, true);
  return bytes;
};

describe("a supported save decodes to the spec's values", () => {
  // Version 64 still terminates strings with a NUL.
  test.each([
    { saveVersion: 68, gameVersion: 29, resourceVersion: 164 },
    { saveVersion: 66, gameVersion: 29, resourceVersion: 164 },
    { saveVersion: 64, gameVersion: 23, resourceVersion: 163 },
  ])("version $saveVersion", (version) => {
    expect(decode(version)).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, saveVersion: version.saveVersion },
    });
  });

  test("an older snapshot keeps its slots without adding seeds, abilities or known recipes", () => {
    const equipped = SNAPSHOT.inventory.equipped.map(({ slot, item }) => ({ slot, item }));
    const old = { ...SNAPSHOT, inventory: { ...SNAPSHOT.inventory, equipped } };
    expect(Schema.decodeUnknownSync(SaveSnapshot)(old)).toStrictEqual(old);
  });

  test("saved seeds are optional unsigned 16-bit integers", () => {
    const valid = Schema.is(SaveSnapshot);
    const copy = { slot: "armor", item: "Fixture Armor", abilities: [] };
    const accepts = (seed: number) =>
      valid({ ...SNAPSHOT, inventory: { items: [], equipped: [{ ...copy, seed }] } });
    expect(accepts(0)).toBe(true);
    expect(accepts(65535)).toBe(true);
    expect(accepts(-1)).toBe(false);
    expect(accepts(65536)).toBe(false);
    expect(accepts(0.5)).toBe(false);
  });

  test.each([64, 66, 68])(
    "version %i reads both learned lists from Geralt's store",
    (saveVersion) => {
      const alchemyRecipes = ["Recipe for fixture tonic", "Recipe for fixture oil"];
      const craftingSchematics = ["Fixture armour schematic", "Fixture boots schematic"];
      const result = decode({ saveVersion, alchemyRecipes, craftingSchematics });
      expect(result).toStrictEqual({
        _tag: "Decoded",
        snapshot: {
          ...SNAPSHOT,
          saveVersion,
          knownRecipes: [...alchemyRecipes, ...craftingSchematics],
        },
      });
    },
  );

  const LONG_FACT = `fixture_${"long_".repeat(30)}opened`;
  const FACTS = [
    { name: "fixture_stash_opened", entries: 1 },
    { name: "fixture_expired", entries: 0 },
    { name: LONG_FACT, entries: 3 },
  ];

  test.each([66, 68])("version %i lists the facts that hold an entry", (saveVersion) => {
    expect(decode({ saveVersion, facts: FACTS })).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, saveVersion, facts: ["fixture_stash_opened", LONG_FACT] },
    });
  });

  test("version 64 reads no facts, and a damaged facts table costs only the facts", () => {
    const v64 = { saveVersion: 64, gameVersion: 23, resourceVersion: 163 } as const;
    expect(decode({ ...v64, facts: FACTS })).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, saveVersion: 64 },
    });
    expect(decode({ facts: FACTS, fault: { _tag: "FactsTrailer" } })).toStrictEqual(damagedFacts);
  });

  test("only newer snapshots can carry a list of fact names", () => {
    const valid = Schema.is(SaveSnapshot);
    expect(valid({ ...SNAPSHOT, facts: [] })).toBe(true);
    expect(valid({ ...SNAPSHOT, facts: [42] })).toBe(false);
    expect(valid({ ...SNAPSHOT, saveVersion: 64, facts: ["stash"] })).toBe(false);
  });

  test.each([
    ["stream size", -20, [0, 0, 0, 0]],
    ["stream header", -16, [0]],
    ["fact count", 4, [255, 255, 255, 255]],
    ["wide name", 8, [4]],
    ["four-byte name length", 8, [0xc1, 0x80, 0x80, 0]],
    ["truncated name", 8, [0xbf]],
    ["truncated entries", 15, [255, 255]],
    ["end marker", 27, [0]],
  ] as const)("a bad %s discards just the facts", (_, offset, bytes) => {
    const body = writeBody({ ...SPEC, facts: [{ name: "test", entries: 1 }] });
    const start = Buffer.from(body).indexOf("SBDF");
    expect(start).toBeGreaterThan(20);
    body.set(bytes, start + offset);
    expect(decodeSave(writeContainer(body))).toStrictEqual(damagedFacts);
  });

  test("fact existence follows entry count regardless of value or expiry", () => {
    const body = writeBody({ ...SPEC, facts: [{ name: "test", entries: 1 }] });
    const value = Buffer.from(body).indexOf("SBDF") + 17;
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength);
    view.setInt16(value, 0, true);
    view.setFloat32(value + 6, -2, true);
    expect(decodeSave(writeContainer(body))).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, facts: ["test"] },
    });
  });

  test("a three-byte length works but oversized fact lists and names give no facts", () => {
    const name = "x".repeat(8192);
    expect(decode({ facts: [{ name, entries: 1 }] })).toMatchObject({
      snapshot: { facts: [name] },
    });
    const many = (count: number, text: string, entries: number) =>
      Array.from({ length: count }, () => ({ name: text, entries }));
    expect(decode({ facts: many(SAVE_LIST_LIMIT + 1, "a", 0) })).toStrictEqual(damagedFacts);
    const result = decode({ facts: many(129, name, 1) });
    expect(result).toStrictEqual(damagedFacts);
  });

  test("empty learned lists give the same snapshot as missing ones", () => {
    expect(decode({ alchemyRecipes: [], craftingSchematics: [] })).toStrictEqual(decode({}));
  });

  test("one learned list survives a missing inventory component and a missing second list", () => {
    const craftingSchematics = ["Fixture boots schematic"];
    const { inventory: _, ...rest } = SNAPSHOT;
    expect(decode({ inventory: undefined, craftingSchematics })).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...rest, knownRecipes: craftingSchematics },
    });
  });

  test.each([64, 66, 68])(
    "version %i keeps only the slotted copy's seed and abilities, by unique ID",
    (saveVersion) => {
      const armor = {
        name: "Fixture Armor",
        quantity: 1,
        tags: ["Armor"],
        runes: ["Glyph"],
        abilities: ["autogen_armor_base", ...Array<string>(14).fill("autogen_armor_armor")],
      };
      const result = decode({
        saveVersion,
        inventory: {
          items: [
            { ...armor, uid: 9, abilities: ["other"] },
            { ...armor, uid: 4, seed: 0xbeef },
            { ...armor, uid: 7, abilities: ["last"] },
          ],
          slots: [[3, 4]],
        },
        horse: undefined,
      });
      expect(result).toMatchObject({
        _tag: "Decoded",
        snapshot: {
          inventory: {
            equipped: [
              {
                slot: "armor",
                item: "Fixture Armor",
                seed: 0xbeef,
                abilities: [
                  ["autogen_armor_base", 1],
                  ["autogen_armor_armor", 14],
                ],
              },
            ],
          },
        },
      });
    },
  );

  test("a body of two chunks", () => {
    const bytes = writeSave({ ...SPEC, padding: 1_500_000 });
    expect(new DataView(bytes.buffer).getUint32(8, true)).toBe(2);
    expect(decodeSave(bytes)).toStrictEqual({ _tag: "Decoded", snapshot: SNAPSHOT });
  });

  test("no level manager gives no level and no inventory, and no tracked quest gives none", () => {
    const result = decode({
      player: { ...SPEC.player, level: undefined },
      trackedQuest: undefined,
    });
    const { trackedQuest: _, inventory: __, ...rest } = SNAPSHOT;
    expect(result).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...rest, player: { x: 2510.5, y: 2418.75, z: 3.5, yaw: 35.5 } },
    });
  });

  test("an empty inventory with nothing equipped, and no horse manager", () => {
    const result = decode({ inventory: { items: [], slots: [] }, horse: undefined });
    expect(result).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...SNAPSHOT, inventory: { items: [], equipped: [] } },
    });
  });

  test.each<readonly [string, Partial<SaveSpec>]>([
    ["no inventory component", { inventory: undefined }],
    ["a different component", { fault: { _tag: "OtherComponent" } }],
  ])("with %s the rest of the save still decodes", (_description, overrides) => {
    const { inventory: _, ...snapshot } = SNAPSHOT;
    expect(decode(overrides)).toStrictEqual({ _tag: "Decoded", snapshot });
  });

  test("game version 29 writes breathing for Geralt and None for the horse", () => {
    const result = decode({ inventory: { ...SPEC.inventory, state: "breathing" } });
    expect(result).toStrictEqual({ _tag: "Decoded", snapshot: SNAPSHOT });
  });

  test("the horse's state can be any name in the table", () => {
    const result = decode({ horse: { ...SPEC.horse, state: "other state" } });
    expect(result).toStrictEqual({ _tag: "Decoded", snapshot: SNAPSHOT });
  });

  test.each<SaveFault>([
    { _tag: "NoSlots" },
    { _tag: "EntityRecordOverrun" },
    { _tag: "StateOutsideTable", store: "player" },
    { _tag: "StateOutsideTable", store: "horse" },
    { _tag: "ComponentCount", count: 2 },
  ])("a malformed store (%j) loses the entire inventory", (fault) => {
    const { inventory: _, ...rest } = SNAPSHOT;
    expect(decode({ inventory: { ...SPEC.inventory, state: "breathing" }, fault })).toStrictEqual({
      _tag: "Decoded",
      snapshot: { ...rest, unread: [{ part: "inventory", reason: "damaged" }] },
    });
  });

  test("each of the 31 slots names its own place, in the game's order", () => {
    const items = Array.from({ length: 31 }, (_, index) => ({
      name: `Gear ${index + 1}`,
      quantity: 1,
      uid: index + 1,
      tags: [],
      abilities: [],
      runes: [],
    }));
    const slots = items.map(({ uid }) => [uid, uid] as const);
    const result = decode({ inventory: { items, slots }, horse: undefined });
    expect(result).toStrictEqual({
      _tag: "Decoded",
      snapshot: {
        ...SNAPSHOT,
        inventory: {
          items: items.map(({ name }) => ({ item: name, quantity: 1 })),
          equipped: EquipmentSlot.literals.map((slot, index) => ({
            slot,
            item: `Gear ${index + 1}`,
            seed: 0x1234,
            abilities: [],
          })),
        },
      },
    });
  });

  test("the generated fixture saves", () => {
    const tags = Object.fromEntries(
      fixtureSaves().map(({ name, bytes }) => [name, decodeSave(bytes)._tag]),
    );
    expect(tags).toEqual({
      "fixture-68.sav": "Decoded",
      "fixture-66.sav": "Decoded",
      "fixture-64.sav": "Decoded",
      "fixture-64-no-playthrough.sav": "UnsupportedVersion",
      "fixture-other-playthrough.sav": "Decoded",
      "fixture-newer-game.sav": "NewerGame",
      "fixture-truncated.sav": "Corrupt",
    });
  });
});

test.each([
  { saveVersion: 64, gameVersion: 18, resourceVersion: 163, playthrough: undefined },
  { saveVersion: 65, gameVersion: 29, resourceVersion: 164, playthrough: SPEC.playthrough },
])("unsupported save $saveVersion reports its game version $gameVersion", (version) => {
  expect(decode(version)).toMatchObject({
    _tag: "UnsupportedVersion",
    error: { saveVersion: version.saveVersion, gameVersion: version.gameVersion },
  });
});

const BAD_RECIPES = {
  alchemyRecipes: ["Recipe for fixture tonic"],
  fault: { _tag: "RecipeType" },
} as const satisfies Partial<SaveSpec>;

describe("a save from a game newer than the decoder knows", () => {
  test.each([
    { saveVersion: 70, gameVersion: 29, resourceVersion: 164 },
    { saveVersion: 70, gameVersion: 30, resourceVersion: 165 },
  ])("is from a newer game at save version $saveVersion", (version) => {
    const result = decode(version);
    expect(result).toMatchObject({
      _tag: "NewerGame",
      error: { saveVersion: 70, gameVersion: version.gameVersion },
    });
    expect(result._tag === "NewerGame" && "reason" in result.error).toBe(false);
  });

  test.each([
    { gameVersion: 30, resourceVersion: 164 },
    { gameVersion: 29, resourceVersion: 165 },
  ])(
    "that fails to read is from a newer game, not damaged (game $gameVersion, resource $resourceVersion)",
    (version) => {
      expect(decode({ ...version, fault: { _tag: "NameZero" } })).toMatchObject({
        _tag: "NewerGame",
        error: {
          saveVersion: 68,
          gameVersion: version.gameVersion,
          reason: "the name index 0 is outside the string table",
          offset: expect.any(Number),
        },
      });
    },
  );

  test("that reads is decoded", () => {
    const result = decode({ gameVersion: 30, resourceVersion: 165 });
    expect(result._tag).toBe("Decoded");
  });

  test("that is cut short is still truncated, so it is read again", () => {
    const bytes = writeSave({ ...SPEC, gameVersion: 30 });
    const error = corrupt(decodeSave(bytes.subarray(0, bytes.length - 20)));
    expect(error.truncated).toBe(true);
  });

  test.each([
    { gameVersion: NEWEST_KNOWN.gameVersion + 1, resourceVersion: 164, reason: "newerGame" },
    { gameVersion: NEWEST_KNOWN.gameVersion, resourceVersion: 165, reason: "damaged" },
  ])(
    "game $gameVersion labels only the damaged part",
    ({ gameVersion, resourceVersion, reason }) => {
      expect(decode({ ...BAD_RECIPES, gameVersion, resourceVersion })).toStrictEqual({
        _tag: "Decoded",
        snapshot: { ...SNAPSHOT, unread: [{ part: "recipes", reason }] },
      });
    },
  );

  test("the newest known versions are the ones the decoder reads", () => {
    expect(NEWEST_KNOWN).toEqual({ saveVersion: 68, gameVersion: 29, resourceVersion: 164 });
  });
});

function partError(overrides: Partial<SaveSpec>) {
  const { failures } = readBody(writeBody({ ...SPEC, ...overrides }), SPEC.saveVersion);
  expect(failures).toHaveLength(1);
  const [failure] = failures;
  if (!failure) throw new Error("expected a failed part");
  return failure.error;
}

describe("damage checks", () => {
  test.each([1, 15])("a %i-byte store payload is too short for the SXAP header", (size) => {
    const payload = new Uint8Array(size);
    if (size >= 4) payload.set(Buffer.from("SXAP"));
    const error = partError({ extraStore: { before: "horse", payload } });
    expect(error.reason).toBe("a stream header runs past its block");
  });

  test.each([
    [0, 1],
    [19, 0],
    [19, 18],
    [19, 20],
  ])("a %i-byte store payload declaring %i bytes is damaged", (length, size) => {
    const payload = new Uint8Array(length);
    if (length) payload.set(Buffer.from("SXAP"));
    const body = writeBody({
      ...SPEC,
      extraStore: { before: "horse", payload, size },
    });
    expect(readBody(body, SPEC.saveVersion).failures.map(({ part }) => part)).toEqual([
      "inventory",
    ]);
  });

  test.each<readonly [SaveFault, RegExp]>([
    [
      { _tag: "RecipeCount", count: SAVE_LIST_LIMIT + 1 },
      /^131073 recipes exceed the limit of 131072$/,
    ],
    [{ _tag: "RecipeCount", count: 2 }, /^alchemyRecipes lists 2 recipes in 2 bytes$/],
    [{ _tag: "RecipeCount", count: 0 }, /^alchemyRecipes lists 0 recipes in 2 bytes$/],
    [{ _tag: "RecipeType" }, /^alchemyRecipes has type Bool, expected array:2,0,CName$/],
    [{ _tag: "RecipeNameZero" }, /^the name index 0 is outside the string table$/],
  ])("rejects a damaged recipe list (%j)", (fault, reason) => {
    const error = partError({ alchemyRecipes: ["Recipe for fixture tonic"], fault });
    expect(error.reason).toMatch(reason);
    expect(error.truncated).toBe(false);
    expect(error.offset).toBeGreaterThan(SAVE_HEADER_SIZE);
  });

  test("a file cut inside a chunk is truncated", () => {
    const bytes = writeSave(SPEC);
    const error = corrupt(decodeSave(bytes.subarray(0, bytes.length - 20)));
    expect(error.truncated).toBe(true);
    expect(error.offset).toBe(bytes.length - 20);
  });

  test.each([
    ["a header size of 3,000", 12, 3000, "the header size 3000 is not 3084"],
    ["65 chunks", 8, 65, "the chunk count 65 is not 1 to 64"],
    [
      "a declared chunk of 2 MiB",
      20,
      2 * 1_048_576,
      "chunk 0 declares 2097152 bytes, more than 1 MiB",
    ],
  ])("%s", (_, at, value, reason) => {
    const error = corrupt(decodeSave(patched(at, value)));
    expect(error).toMatchObject({ offset: at, reason, truncated: false });
  });

  test("a chunk whose compressed bytes stop early, with consistent sizes, fails in LZ4", () => {
    const whole = writeSave(SPEC);
    const bytes = whole.slice(0, whole.length - 5);
    const view = new DataView(bytes.buffer);
    view.setUint32(16, view.getUint32(16, true) - 5, true);
    const error = corrupt(decodeSave(bytes));
    expect(error).toMatchObject({
      reason: "the LZ4 block ends inside a literal run",
      truncated: false,
    });
  });

  test.each<readonly [string, SaveFault, RegExp]>([
    [
      "a string count larger than the bytes left",
      { _tag: "StringCount", count: 60_000, fill: false },
      /^the string table lists 60000 names in \d+ bytes$/,
    ],
    ["a name index of 0", { _tag: "NameZero" }, /^the name index 0 is outside the string table$/],
    [
      "two variables at one offset",
      { _tag: "DuplicateVariable" },
      /^two variables share an offset$/,
    ],
    [
      "65,536 names that fit in the bytes",
      { _tag: "StringCount", count: SAVE_NAME_LIMIT + 1, fill: true },
      /^65536 names exceed the limit of 65535$/,
    ],
    [
      "roots over their limit",
      { _tag: "RootCount", count: SAVE_ROOT_LIMIT + 1 },
      /^1025 roots exceed the limit of 1024$/,
    ],
    [
      "variables over their limit",
      { _tag: "VariableCount", count: SAVE_VARIABLE_LIMIT + 1 },
      /^2097153 variables exceed the limit of 2097152$/,
    ],
  ])("%s fails the whole save", (_, fault, reason) => {
    const error = corrupt(decode({ fault }));
    expect(error.reason).toMatch(reason);
    expect(error.truncated).toBe(false);
    expect(error.offset).toBeGreaterThan(SAVE_HEADER_SIZE);
  });

  test.each<readonly [string, SaveFault, RegExp]>([
    [
      "a pin Size larger than the bytes left",
      { _tag: "ListSize", list: "known", size: 1002 },
      /^a list of 1002 items has only 16 bytes$/,
    ],
    [
      "a journal over the list limit",
      { _tag: "ListSize", list: "journal", size: SAVE_LIST_LIMIT + 1 },
      /^131073 items exceed the limit of 131072$/,
    ],
    [
      "pin tags over the list limit",
      { _tag: "ListSize", list: "known", size: SAVE_LIST_LIMIT + 1 },
      /^131073 items exceed the limit of 131072$/,
    ],
    [
      "Gwent cards over the list limit",
      { _tag: "ListSize", list: "cards", size: SAVE_LIST_LIMIT + 1 },
      /^131073 items exceed the limit of 131072$/,
    ],
    [
      "containers over the list limit",
      { _tag: "ContainerCount", count: SAVE_LIST_LIMIT + 1 },
      /^131073 containers exceed the limit of 131072$/,
    ],
    [
      "a store ending immediately after the inventory class name",
      { _tag: "MissingItemCount" },
      /^the inventory header runs past its stream$/,
    ],
    [
      "an item count larger than the bytes left",
      { _tag: "ItemCount", count: 1000 },
      /^an inventory of 1000 items has only \d+ bytes$/,
    ],
    [
      "an inventory with a byte too many after its items",
      { _tag: "ItemTrailer" },
      /^the inventory has 7 bytes after its items, not 6 \(a second component, or a save a mod edited\)$/,
    ],
    [
      "an item that declares 255 attributes",
      { _tag: "AttributeCount" },
      /^an item runs past its inventory$/,
    ],
    [
      "a rune that declares 255 enhancements",
      { _tag: "EnhancementCount" },
      /^an item runs past its inventory$/,
    ],
    ["tags that end in no 0", { _tag: "TagsNoEnd" }, /^an item's tags have no end$/],
    [
      "a byte after the 32 slots",
      { _tag: "SlotsTrailer" },
      /^itemSlots has bytes after its slots$/,
    ],
    ["33 item slots", { _tag: "SlotCount", count: 33 }, /^itemSlots has 33 slots, not 32$/],
    [
      "a slot that holds an item the inventory lacks",
      { _tag: "LostSlotItem" },
      /^the silverSword slot holds item 1004, which the inventory lacks$/,
    ],
  ])("%s", (_, fault, reason) => {
    const error = partError({ fault });
    expect(error.reason).toMatch(reason);
    expect(error.truncated).toBe(false);
    expect(error.offset).toBeGreaterThan(SAVE_HEADER_SIZE);
  });

  test("an item in EES_InvalidSlot", () => {
    const inventory = { ...SPEC.inventory, slots: [[0, 4]] } as const;
    expect(partError({ inventory }).reason).toBe("an item sits in EES_InvalidSlot");
  });

  const [first, second] = SPEC.inventory.items;
  const items = [first, { ...second, uid: first.uid }];

  test("a slot that holds a unique ID two items share", () => {
    const error = partError({ inventory: { items, slots: [[1, first.uid]] } });
    expect(error.reason).toBe(
      `the silverSword slot holds item ${first.uid}, which two items share`,
    );
  });

  test("a shared unique ID that no slot holds is no fault", () => {
    expect(decode({ inventory: { items, slots: [] } })._tag).toBe("Decoded");
  });

  test("a playthrough ID that is not 16 hex digits", () => {
    const error = corrupt(decode({ playthrough: "not-a-playthrough" }));
    expect(error.reason).toBe("the playthroughId is not 16 hex digits");
  });
});
