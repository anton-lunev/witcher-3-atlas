import { decodeManifest, validatedSearchJson } from "../../src/data/manifest.ts";
import { Effect, Schema } from "effect";
import { expect, test } from "vitest";
import { renderHook } from "vitest-browser-react";
import { SearchFile, StringsFile } from "../../src/data/schema.ts";
import i18next, { i18nReady } from "../../src/i18n/i18n.ts";
import { browserIndex, useMatches, type BackgroundIndex } from "../../src/search/client.ts";
import { buildIndex } from "../../src/search/index.ts";
import { EXPANDED_LIMIT, labelOf, type Matches } from "../../src/search/types.ts";
import {
  buildSyntheticSearchJson,
  buildSyntheticStringsJson,
} from "../data/synthetic-manifests.ts";

test("a late reply cannot replace results after changing language mid-query", async () => {
  const file = Schema.decodeSync(Schema.fromJsonString(SearchFile))(buildSyntheticSearchJson());
  let finishEnglish: (rows: Matches) => void = () => {};
  const en = new Promise<Matches>((resolve) => {
    finishEnglish = resolve;
  });
  const rows: Matches = [["places", [], 13]];
  const index = (reply: Promise<Matches>): BackgroundIndex => ({
    file,
    warm: () => {},
    search: () => reply,
    find: async () => undefined,
  });
  const english = index(en);
  const russian = index(Promise.resolve(rows));
  const { result, rerender } = await renderHook(
    (client: BackgroundIndex = english) => useMatches(client, "13", file.regions[0]),
    { initialProps: english },
  );
  await rerender(russian);
  await expect.poll(() => result.current).toEqual(rows);
  finishEnglish([]);
  await en;
  await rerender(russian);
  expect(result.current).toEqual(rows);
});

test("worker search preserves the ranked rows, totals, numbering and hidden choices in both languages", async () => {
  await i18nReady;
  const file = await Effect.runPromise(
    decodeManifest(SearchFile, buildSyntheticSearchJson({ pins: 1300, items: 1200 })),
  );
  expect(validatedSearchJson(file)).toBeDefined();
  const original = Schema.decodeSync(Schema.fromJsonString(StringsFile))(
    buildSyntheticStringsJson(),
  );
  try {
    for (const language of ["en", "ru"]) {
      await i18next.changeLanguage(language);
      const word = language === "en" ? "Northern" : "Северный";
      const strings = {
        ...original,
        strings: Object.fromEntries(
          Object.keys(original.strings).map((key, i) => [key, word + " " + (i % 25)]),
        ),
      };
      const data = { file, strings, entry: undefined, legend: undefined, language };
      const inline = buildIndex(data);
      const client = browserIndex(data, () => {
        throw new Error("Unexpected inline fallback");
      });
      if (!("warm" in client)) throw new Error("Expected background search");
      expect(browserIndex({ ...data, language: undefined }, buildIndex)).toBe(client);
      for (const text of [word, word.slice(0, 3) + "zzz", word + " 17", "13"]) {
        const expected = [...inline.search(text, file.regions[0])].map(([group, rows]) => [
          group,
          rows.slice(0, EXPANDED_LIMIT),
          rows.length,
        ]);
        expect(await client.search(text, file.regions[0])).toEqual(expected);
      }
      for (const key of ["spot:520", "item:399", file.spots[520]!.sel]) {
        expect(await client.find(key)).toEqual(inline.find(key));
      }
      const hidden = inline.search(word).get("places")?.[EXPANDED_LIMIT];
      if (hidden === undefined) throw new Error("Missing result beyond the display limit");
      expect(await client.find(labelOf(hidden))).toEqual(hidden);
    }
  } finally {
    await i18next.changeLanguage("en");
  }
}, 30000);
