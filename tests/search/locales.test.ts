import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { AtlasEntry, SearchFile, StringsFile } from "../../src/data/schema.ts";
import i18n, { i18nReady } from "../../src/i18n/i18n.ts";
import { type SearchIndex, buildIndex } from "../../src/search/index.ts";

// Made-up names in Russian, as the `ru` strings file would hold them.
const strings = Schema.decodeSync(StringsFile)({
  locale: "ru",
  strings: {
    "1": "Велен",
    "10": "Пёсья Слобода",
    "11": "Вороньё Гнездо",
    "12": "Каменный Брод",
  },
});

const entry = Schema.decodeSync(AtlasEntry)({
  schemaVersion: 1,
  gameBuild: "test",
  regions: [{ id: "velen", manifest: "velen.json", nameStringIds: ["1"] }],
  locales: [],
  coverage: "coverage.json",
  legend: "legend.json",
});

const file = Schema.decodeSync(SearchFile)({
  regions: ["velen"],
  kinds: [],
  spots: [
    { _tag: "Pin", region: 0, sel: "velen/RoadSign/a", pinType: "RoadSign", name: "10" },
    { _tag: "Pin", region: 0, sel: "velen/RoadSign/b", pinType: "RoadSign", name: "11" },
    { _tag: "Pin", region: 0, sel: "velen/RoadSign/c", pinType: "RoadSign", name: "12" },
  ],
  quests: [],
  items: [],
  cards: [],
  random: [],
});

let index: SearchIndex;
beforeAll(async () => {
  await i18nReady;
  await i18n.changeLanguage("ru");
  index = buildIndex({ file, strings, legend: undefined, entry });
  return async () => {
    await i18n.changeLanguage("en");
  };
});

const first = (query: string) => index.search(query).get("places")?.[0]?.name;

test.each([
  ["the full name", "Пёсья Слобода"],
  ["the name typed without ё", "Песья слобода"],
  ["the first half of the name", "Пёсья"],
  ["the start of a word", "слоб"],
  ["one letter wrong", "Песья Слабода"],
])("%s finds the place", (_label, query) => {
  expect(first(query)).toBe("Пёсья Слобода");
});

test("ё in the query finds a name written with ё, and е finds it too", () => {
  expect(first("воронье")).toBe("Вороньё Гнездо");
  expect(first("ВОРОНЬЁ")).toBe("Вороньё Гнездо");
});

test("a place's row names its region in the interface's language", () => {
  const [row] = index.search("брод").get("places") ?? [];
  expect(row?.detail).toContain("Велен");
});

test("switching interface language changes which pin types find a place", async () => {
  expect(first("указатель")).toBeDefined();
  try {
    await i18n.changeLanguage("en");
    const english = buildIndex({ file, strings, legend: undefined, entry });
    expect(english.search("road sign").get("places")).toHaveLength(3);
    expect(english.search("указатель").size).toBe(0);
  } finally {
    await i18n.changeLanguage("ru");
  }
});
