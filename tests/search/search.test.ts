import { expect, test } from "vitest";
import {
  SEARCH_RESULT_LIMIT,
  type SearchEntry,
  buildIndex,
  search,
} from "../../src/search/index.ts";
import { fold, tokenize } from "../../src/search/normalize.ts";

const NAMES = [
  "Raven's Perch",
  "Lower Warren",
  "Upper Warren",
  "Miller's Ford",
  "Old Salt Harbour",
  "Gallows Crossroads",
  "Wolf Hill Lighthouse",
  "Hermit's Hollow",
  "Burnt Mill",
  "Drowned Chapel",
  "Stonecutters' Camp",
  "Widow's Grotto",
  "Heron Marsh",
  "Blackwater Ferry",
  "Thornfield Inn",
  "Abandoned Watchtower",
  "Harbour Notice Board",
  "Smugglers' Cache",
  "Whispering Barrow",
  "Northern Gate",
  "Southern Gate",
  "Bridge of the Three Sisters",
  "Ashen Grove",
  "Kingfisher Inn",
  "Raven's Ford",
  "Perch Street Market",
  "Salt Works",
  "Lighthouse Keeper's Hut",
  "Mill Pond",
  "Crossroads Shrine",
];
const entries: ReadonlyArray<SearchEntry> = NAMES.map((text, index) => ({
  id: `fixture-land/RoadSign/n${index}`,
  text,
  kind: "feature",
}));
const index = buildIndex(entries);
const texts = (query: string): ReadonlyArray<string> =>
  search(index, query).map((entry) => entry.text);

test("fold removes marks, lower-cases and maps the letters NFKD leaves alone", () => {
  expect(fold("Żółw")).toBe("zolw");
  expect(fold("Straße")).toBe("strasse");
  expect(fold("ガード")).toBe("ガード".normalize("NFKD"));
  expect(fold("ﺍﻟﻌﺮﺑﻴﺔ")).toBe("العربية");
});

test("tokenize splits on punctuation and splits CJK words into characters", () => {
  expect(tokenize("Raven's Perch")).toEqual(["Raven", "s", "Perch"]);
  expect(tokenize("古い砦")).toEqual(["古", "い", "砦"]);
  expect(tokenize(" - ' ")).toEqual([]);
});

test.each([
  ["a full name", "Wolf Hill Lighthouse", "Wolf Hill Lighthouse"],
  ["a half-typed name", "Gallows Cro", "Gallows Crossroads"],
  ["the wrong case", "oLD sALT hARBOUR", "Old Salt Harbour"],
  ["two adjacent letters swapped", "Drwoned Chapel", "Drowned Chapel"],
  ["one letter replaced", "Whispering Barriw", "Whispering Barrow"],
  ["the last word only", "Watchtower", "Abandoned Watchtower"],
  ["the words reversed", "Sisters Three the of Bridge", "Bridge of the Three Sisters"],
  ["an apostrophe left out", "ravens perch", "Raven's Perch"],
])("%s finds the place first", (_label, query, expected) => {
  expect(texts(query)[0]).toBe(expected);
});

test("a word shared by two places returns both", () => {
  expect(texts("perch")).toEqual(["Raven's Perch", "Perch Street Market"]);
});

test("no tokens and no match both return nothing", () => {
  expect(texts("")).toEqual([]);
  expect(texts("'-")).toEqual([]);
  expect(texts("zzzz")).toEqual([]);
});

test("an index is reused for the same entries array", () => {
  expect(buildIndex(entries)).toBe(index);
  expect(buildIndex([...entries])).not.toBe(index);
});

test("results are capped and carry the entry", () => {
  const many = buildIndex(
    Array.from({ length: 40 }, (_, n): SearchEntry => ({
      id: `r/Rift/${n}`,
      text: `Rift ${n}`,
      kind: "feature",
    })),
  );
  const results = search(many, "rift");
  expect(results).toHaveLength(SEARCH_RESULT_LIMIT);
  expect(results[0]).toMatchObject({ kind: "feature" });
  expect(results[0]?.id.startsWith("r/Rift/")).toBe(true);
  expect(many.size).toBe(40);
});
