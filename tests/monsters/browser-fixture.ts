import { Schema } from "effect";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import { CATALOG_FILES, LOOT_REQUEST, PLACES } from "../agent/fixture.ts";
import { Q1 } from "../quests/data.ts";
import { featureJson } from "../builders.ts";
import {
  BESTIARY,
  bestiaryJson,
  MONSTERS,
  monstersJson,
  WOLF,
  dropTables,
  WOLF_TROPHY,
} from "./data.ts";

const ATLAS = "/atlas.json";
const MANIFEST = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const FEATURES = "/data/regions/fixture-land/features.0000000000000000.json";
const OTHER = "/data/regions/other-land/";
const atlas = Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES[ATLAS]);
const SEARCH = `/${atlas.search ?? ""}`;
const search = Schema.decodeUnknownSync(SearchFile)(CATALOG_FILES[SEARCH]);
const stringsPath = `/${atlas.locales[0]?.strings ?? ""}`;
const strings = Schema.decodeUnknownSync(StringsFile)(CATALOG_FILES[stringsPath]);

const browserSearch = {
  ...search,
  regions: [...search.regions, "other-land"],
  monsters: search.monsters?.map((monster) =>
    monster.entry === WOLF
      ? { ...monster, spawns: [...monster.spawns, { region: 1, count: 1 }] }
      : monster,
  ),
};

export const BESTIARY_BROWSER_FILES = {
  ...CATALOG_FILES,
  [ATLAS]: {
    ...atlas,
    regions: [
      ...atlas.regions,
      {
        id: "other-land",
        nameStringIds: ["9001200"],
        manifest: "data/regions/other-land/manifest.aaaaaaaaaaaaaaaa.json",
      },
    ],
  },
  [stringsPath]: {
    ...strings,
    strings: { ...strings.strings, "9001200": "Other Land" },
  },
  [SEARCH]: browserSearch,
  [FEATURES]: {
    region: "fixture-land",
    features: [...PLACES, featureJson("fixture_nest", "MonsterNest", -20, 70)],
  },
  [`/${BESTIARY}`]: {
    ...bestiaryJson,
    entries: bestiaryJson.entries.map((entry) =>
      entry.id === WOLF
        ? { ...entry, regions: [...entry.regions, { region: "other-land", spawns: 1 }] }
        : entry,
    ),
  },
  [`${OTHER}manifest.aaaaaaaaaaaaaaaa.json`]: {
    ...(CATALOG_FILES[MANIFEST] as object),
    id: "other-land",
    files: { features: "features.0000000000000000.json", monsters: MONSTERS },
  },
  [`${OTHER}features.0000000000000000.json`]: { region: "other-land", features: [] },
  [`${OTHER}${MONSTERS}`]: {
    region: "other-land",
    spawns: [{ ...monstersJson.spawns[0], id: "other-land/Encounter/other_wolves" }],
  },
};

const loot = CATALOG_FILES[LOOT_REQUEST] as {
  items: ReadonlyArray<unknown>;
  tables: ReadonlyArray<unknown>;
};
const journal = BESTIARY_BROWSER_FILES[`/${BESTIARY}`];
export const FULL_ENTRY_FILES = {
  ...BESTIARY_BROWSER_FILES,
  [SEARCH]: {
    ...browserSearch,
    items: [
      ...search.items,
      {
        nameStringId: "9001150",
        quality: 2,
        sold: [search.spots.findIndex((spot) => spot._tag === "Merchant")],
        found: [],
        picked: [],
      },
    ],
  },
  [`/${BESTIARY}`]: {
    ...journal,
    quests: [{ id: Q1, titleStringId: "9001180" }],
    entries: journal.entries.map((entry) =>
      entry.id === WOLF ? { ...entry, quests: [Q1] } : entry,
    ),
  },
  [stringsPath]: {
    ...strings,
    strings: {
      ...strings.strings,
      "9001200": "Other Land",
      "9001150": "Beast Oil",
      "9001151": "Wolf Trophy",
      "9001191": "Fire resistance",
      "9001192": "Knock-down",
      "9001193": "Knock-down",
    },
  },
  [LOOT_REQUEST]: {
    ...loot,
    tables: [...loot.tables, ...dropTables],
    items: [
      ...loot.items,
      {
        id: "fixture_oil",
        nameStringId: "9001150",
        quality: 2,
        category: "oil",
        quest: false,
        icon: "data/items/fixture_oil.0123456789abcdef.webp",
      },
      { id: WOLF_TROPHY, nameStringId: "9001151", quality: 2, category: "trophy", quest: false },
    ],
  },
};
