import { oracleProperty } from "@tanstack/oracles";
import { Schema } from "effect";
import fc from "fast-check";
import { AtlasEntry, RegionId, SearchFile, StringsFile } from "../../src/data/schema.ts";
import { i18nReady } from "../../src/i18n/i18n.ts";
import { buildIndex, GROUP_PREVIEW, labelOf } from "../../src/search/index.ts";
import { fold, tokenize } from "../../src/search/normalize.ts";
import { matches } from "../../src/search/types.ts";
import { cases, compare } from "./compare.ts";

await i18nReady;
const authority = "docs/ui.md §6.4, owner ruling 2026-12-12";
const regions = ["velen", "skellige"].map((id) => Schema.decodeSync(RegionId)(id));
const entry = Schema.decodeSync(AtlasEntry)({
  schemaVersion: 1,
  gameBuild: "test",
  locales: [],
  legend: "legend.json",
  coverage: "coverage.json",
  regions: regions.map((id, i) => ({ id, manifest: id + ".json", nameStringIds: [String(i + 1)] })),
});

const groups = ["places", "quests", "people", "items", "cards", "monsters"];
const icons = ["pin", "pin", "pin", "item", "card", "monster"];
const keys = ["spot:0", "quest:0", "spot:1", "item:0", "card:0", "monster:0"];
const pin = (i: number, region: number) => `${regions[region]}/RoadSign/pin_${i}`;

function index(
  names: readonly string[],
  alternate = false,
  mixed: boolean | "same detail" = false,
) {
  const spots = names.map((_, i) => {
    const region = alternate ? i % 2 : 0;
    return {
      _tag: "Pin" as const,
      region,
      sel: pin(i, region),
      pinType: "RoadSign",
      name: String(10 + i),
    };
  });
  return buildIndex({
    entry,
    legend: undefined,
    strings: Schema.decodeSync(StringsFile)({
      locale: "en",
      strings: {
        "1": "Velen",
        "2": "Skellige",
        "3": names[0] ?? "",
        ...Object.fromEntries(names.map((n, i) => [10 + i, n])),
      },
    }),
    file: Schema.decodeSync(SearchFile)({
      regions,
      kinds: [],
      random: [],
      spots: mixed
        ? [
            ...spots,
            {
              _tag: "Pin",
              region: 0,
              sel: "velen/GwentPlayer/b",
              pinType: "GwentPlayer",
              name: "10",
            },
          ]
        : spots,
      quests: mixed
        ? [{ id: "q_test", expansion: "base", region: 0, titleStringId: "10", type: "main" }]
        : [],
      items: mixed ? [{ nameStringId: "10", sold: [], picked: [], found: [0] }] : [],
      cards: mixed
        ? [
            {
              nameStringId: "3",
              won: mixed === "same detail" ? [] : [1],
              sold: [],
              found: [0],
              quests: [],
            },
          ]
        : [],
      monsters: mixed
        ? [{ entry: "00000001-00000002-00000003-00000004", nameStringId: "10", spawns: [] }]
        : [],
    }),
  });
}

const aliases = [
  ["ﺍﻟﻌﺮﺑﻴﺔ", "العربية"],
  ["São João", "sao joao"],
  ["Český Krumlov", "cesky krumlov"],
  ["Crow's Perch", "CROW'S PERCH"],
  ["Cœur Brûlé", "coeur brule"],
  ["Straße", "STRASSE"],
  ["Árvíztűrő", "arvizturo"],
  ["Città", "citta"],
  ["ガード", "ｶﾞｰﾄﾞ"],
  ["한글", "한글"],
  ["Żółw", "ZOLW"],
  ["Пёсья край", "Песья краи"],
  ["古老城门", "老城"],
  ["古老城門", "老城"],
  ["Cañón", "CANON"],
  ["Peña", "pena"],
  ["İĞDIR ışık", "igdir isik"],
  ["Ґанок Київ", "ганок киів"],
  ["Đ", "d"],
  ["ð", "d"],
  ["þ", "th"],
  ["Ø", "o"],
  ["Æ", "ae"],
  ["Ґ", "г"],
] as const;
const terms = (s: string) => tokenize(s).map(fold).filter(Boolean);
const places = (names: readonly string[], query: string) =>
  index(names)
    .search(query)
    .get("places")
    ?.map((row) => row.key) ?? [];

oracleProperty({
  id: "search-fold",
  owns: ["src/search/normalize.ts#fold"],
  law: {
    statement: "Folding any text twice preserves the first fold.",
    authority: "tests/search/search.test.ts, fold",
    limits: "Unicode strings up to 40 code points.",
  },
  histories: {
    arbitrary: fc.string({ unit: "binary", maxLength: 40 }),
    runs: 100,
    fixedSeeds: [3984],
    states: ["marks"],
    constructed: [{ name: "voice and accent", enters: ["marks"], build: () => "ガŁódź" }],
  },
  reached: (s: string) => (s.includes("ガ") ? ["marks"] : []),
  ...compare(
    "idempotence",
    () => true,
    (s: string) => fold(fold(s)) === fold(s),
    false,
    { constructed: "voice and accent" },
  ),
});

oracleProperty({
  id: "search-languages",
  owns: ["src/search/normalize.ts#tokenize", "src/search/index.ts#buildIndex"],
  law: {
    statement:
      "Equivalent spellings find the same name, including decomposed and compatibility characters.",
    authority,
    limits: "One representative per supported language, plus Han substrings.",
  },
  ...cases(aliases, ([name]) => name),
  ...compare(
    "localized hits",
    () => [["spot:0"], ["spot:0"]],
    ([name, query]: (typeof aliases)[number]) => [
      places([name], query),
      places([name], name.normalize("NFD")),
    ],
    [[], []],
  ),
});

const pairs = [
  "ガカ",
  "ゴコ",
  "パハ",
  "バハ",
  "ばは",
  "がか",
  "ぱは",
  "だた",
  "カ゚カ",
  "ㇷ゚ㇷ",
  "セ゚セ",
  "각ᆨ각",
  "한하",
  "각가",
  "강가",
  "밥바",
  "목모",
  "길기",
  "환화",
  "책채",
];
oracleProperty({
  id: "search-whole-characters",
  owns: ["src/search/index.ts#buildIndex", "src/search/normalize.ts#tokenize"],
  law: {
    statement:
      "A CJK character matches itself inside a word and never a partial syllable or voicing.",
    authority,
    limits: "Kana and Hangul pairs in both directions.",
  },
  ...cases(pairs, (pair) => pair),
  ...compare(
    "character matches",
    () => [
      [["spot:0"], []],
      [["spot:1"], []],
    ],
    (pair: string) => {
      const characters = [pair.slice(0, -1), pair.slice(-1)];
      const names = characters.map((c) => "山" + c);
      return characters.map((c, i) => [places(names, c), places([names[1 - i] ?? ""], c)]);
    },
    [
      [["spot:0"], []],
      [["spot:0", "spot:1"], ["spot:0"]],
    ],
  ),
});

const empty = ["", " ", "\t\n", " - ' ", "。", "!!!", "\u0301"];
oracleProperty({
  id: "search-empty",
  owns: ["src/search/normalize.ts#tokenize", "src/search/index.ts#buildIndex"],
  law: {
    statement: "Queries without searchable terms return no groups.",
    authority,
    limits: "Empty text, whitespace, punctuation and detached accents.",
  },
  ...cases(empty, (s) => (s.length === 0 ? "empty" : "separators")),
  ...compare(
    "empty results",
    () => [[], []],
    (s: string) => [terms(s), [...index(["Fort"], false, true).search(s)]],
    [[], ["places"]],
  ),
});

const words = ["Elm", "Fort", "Moor", "Порт", "Cœur", "Old Mill", "古城"];
oracleProperty({
  id: "search-groups",
  owns: ["src/search/index.ts#buildIndex"],
  law: {
    statement: "Groups keep their display order and each matching key occurs once.",
    authority,
    limits: "One match per group, sourced cards only.",
  },
  ...cases(words, (s) => s),
  ...compare(
    "group keys",
    () => groups.map((group, i) => [group, [[keys[i], icons[i]]]]),
    (word: string) =>
      [...index([word], false, true).search(word)].map(([group, rows]) => [
        group,
        rows.map((r) => [r.key, r.icon.kind]),
      ]),
    [["items", ["item:0"]]],
  ),
});

const rivals = [
  ...words.map((word) => [word, word + " " + word] as const),
  ["Old Mill", "Mill Old"],
  ["北西", "西北"],
  ["Łódź", "Lodz"],
  ["ёлка", "елка"],
  ["Straße", "Strasse"],
  ["Ａ", "A"],
] as const;
const competitions = fc.record({
  pair: fc.constantFrom(...rivals),
  count: fc.integer({ min: 1, max: 200 }),
});
type Competition = { pair: (typeof rivals)[number]; count: number };
const thresholds = [1, 5, 200];
const contests = rivals.flatMap((pair) => thresholds.map((count) => ({ pair, count })));
oracleProperty({
  id: "search-exact-first",
  owns: ["src/search/index.ts#buildIndex", "src/search/types.ts#matches"],
  law: {
    statement:
      "The exact spelling leads its group ahead of longer, reordered and folded rivals, through both display limits.",
    authority,
    limits: "One exact row, up to 200 rivals. Other scores are free.",
  },
  histories: {
    arbitrary: competitions,
    runs: 24,
    fixedSeeds: [521],
    bases: 1,
    states: thresholds.map(String),
    constructed: contests.map(({ pair, count }) => ({
      name: [...pair, count].join("/"),
      enters: [String(count)],
      build: () => ({ pair, count }),
    })),
  },
  reached: (h: Competition) => (thresholds.includes(h.count) ? [String(h.count)] : []),
  ...compare(
    "first and limits",
    ({ count }: Competition) => [`spot:${count}`, 5, Math.min(count + 1, 200), count + 1],
    ({ pair: [query, rival], count }: Competition) => {
      const [, rows, total] =
        matches(index([...Array<string>(count).fill(rival), query]), query)[0] ?? [];
      return [rows?.[0]?.key, GROUP_PREVIEW, rows?.length, total];
    },
    ["spot:0", 5, 2, 2],
    { constructed: "Fort/Fort Fort/1" },
  ),
});

const local = words.flatMap((word) => [0, 1].map((region) => ({ word, region })));
oracleProperty({
  id: "search-current-region",
  owns: ["src/search/index.ts#buildIndex"],
  law: {
    statement: "The current region wins among equal names.",
    authority,
    limits: "Equal pins in two regions.",
  },
  ...cases(local, ({ region }) => String(region)),
  ...compare(
    "local first",
    ({ region }: (typeof local)[number]) => [`spot:${region}`, `spot:${1 - region}`],
    ({ word, region }: (typeof local)[number]) =>
      index([word, word], true)
        .search(word, regions[region])
        .get("places")
        ?.map((r) => r.key),
    ["spot:1", "spot:0"],
  ),
});

const typoPairs = [
  ["Keira", "Deira"],
  ["Potion", "Motion"],
  ["Garden", "Warden"],
  ["Castle", "Cattle"],
] as const;
oracleProperty({
  id: "search-typo",
  owns: ["src/search/index.ts#buildIndex"],
  law: {
    statement: "A one-edit alternative appears only when no exact or prefix hit exists.",
    authority,
    limits: "Single word, one substitution, sourced documents.",
  },
  ...cases(typoPairs, ([q]) => q),
  ...compare(
    "fallback",
    () => [["spot:0"], ["spot:0"], ["spot:0"]],
    ([q, near]: (typeof typoPairs)[number]) => [
      places([q, near], q),
      places([q + " Hall", near], q),
      places([near], q),
    ],
    [["spot:0", "spot:1"], ["spot:0"], []],
  ),
});

const duplicates = [2, 5, 6, 12, 201];
oracleProperty({
  id: "search-numbered",
  owns: [
    "src/search/index.ts#buildIndex",
    "src/search/index.ts#numbered",
    "src/search/types.ts#labelOf",
  ],
  law: {
    statement:
      "Identical options keep numeric extract order across queries, and keys and pin IDs recover the same pin.",
    authority,
    limits: "Identical details, no literal number suffix.",
  },
  ...cases(duplicates, (n) => String(n)),
  ...compare(
    "numbers",
    (n: number) =>
      Array.from({ length: n }, (_, i) => [
        `spot:${i}`,
        `spot:${i}`,
        `spot:${i}`,
        ...Array<string>(3).fill(`Camp (${i + 1}), Road Sign · in Velen`),
      ]),
    (n: number) => {
      const search = index(Array<string>(n).fill("Camp"));
      const queries = ["Ca", "Camp (2)", "Camp"];
      const rows = queries.map((q, i) => search.search(q, regions[i]).get("places") ?? []);
      return rows[0]?.map(({ key }, i) => [
        key,
        search.row(key)?.key,
        search.find(pin(i, 0))?.key,
        ...rows.map((list) => list[i] && labelOf(list[i])),
      ]);
    },
    [["spot:0", "spot:0", "spot:0", "Camp"]],
  ),
});

const labels = ["Fort", "Old Mill", "Hill, West", "古城", "Łódź"];
oracleProperty({
  id: "search-agent",
  owns: ["src/search/index.ts#buildIndex", "src/search/types.ts#labelOf"],
  law: {
    statement:
      "An agent can name an unseen row by full option label, key or unique name. Ambiguous bare names choose nothing.",
    authority: "src/search/types.ts SearchIndex.find, docs/ui.md §6.4",
    limits: "English labels, including commas, alias-only hits, numbered pins and all six groups.",
  },
  ...cases(labels, (word) => word),
  ...compare(
    "agent lookup",
    (word: string) => [
      "region:velen",
      "spot:1",
      undefined,
      "spot:0",
      undefined,
      undefined,
      "card:0",
      ...keys.flatMap((key) => [key, key]),
      word,
      "spot:1",
      "item:0",
      "card:0",
    ],
    (word: string) => {
      const search = index([word, word]);
      const mixed = index([word], false, true);
      const shared = index([word], false, "same detail");
      const alias = index(["???", "???"]);
      return [
        search.find("Velen, Map")?.key,
        search.find(word + " (2), Road Sign · in Velen")?.key,
        search.find(word)?.key,
        search.find(word + " (1)")?.key,
        search.row("spot:99")?.key,
        mixed.find("monster:99")?.key,
        mixed.find(word + ", Won from 1 player · Found in 1 place")?.key,
        ...[...mixed.search(word).values()]
          .flat()
          .flatMap((row) => [mixed.find(row.key)?.key, mixed.find(labelOf(row))?.key]),
        index([word]).find(word)?.name,
        alias.find("??? (2), Road Sign · in Velen")?.key,
        shared.find(word + " (1), Found in 1 place")?.key,
        shared.find(word + " (2), Found in 1 place")?.key,
      ];
    },
    [undefined],
  ),
});
