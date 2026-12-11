import { Schema } from "effect";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import { CATALOG_FILES, PLACES } from "../agent/fixture.ts";
import { featureJson } from "../builders.ts";
import { BESTIARY, bestiaryJson, MONSTERS, monstersJson, WOLF } from "./data.ts";

const ATLAS = "/atlas.json";
const MANIFEST = "/data/regions/fixture-land/manifest.aaaaaaaaaaaaaaaa.json";
const FEATURES = "/data/regions/fixture-land/features.0000000000000000.json";
const OTHER = "/data/regions/other-land/";
const atlas = Schema.decodeUnknownSync(AtlasEntry)(CATALOG_FILES[ATLAS]);
const SEARCH = `/${atlas.search ?? ""}`;
const search = Schema.decodeUnknownSync(SearchFile)(CATALOG_FILES[SEARCH]);
const stringsPath = `/${atlas.locales[0]?.strings ?? ""}`;
const strings = Schema.decodeUnknownSync(StringsFile)(CATALOG_FILES[stringsPath]);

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
  [SEARCH]: {
    ...search,
    regions: [...search.regions, "other-land"],
    monsters: search.monsters?.map((monster) =>
      monster.entry === WOLF
        ? { ...monster, spawns: [...monster.spawns, { region: 1, count: 1 }] }
        : monster,
    ),
  },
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
