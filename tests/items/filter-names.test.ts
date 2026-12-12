import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId, StringsFile } from "../../src/data/schema.ts";
import { filterNames } from "../../src/items/browse.ts";

const id = Schema.decodeSync(StringId);
const names = (locale: "en" | "ru", sword: string) =>
  Schema.decodeSync(StringsFile)({
    locale,
    strings: {
      "1": "Steel 42-axe! _Sword1",
      "2": `<b>${sword}</b> Łódź 23`,
      "3": `${sword} Łódź 41`,
    },
  });

test("item filters match word prefixes in any order and follow the current language", () => {
  const en = names("en", "Sword");
  const ru = names("ru", "Меч");
  const matches = (strings: StringsFile, text: string) => {
    const match = filterNames(strings, text);
    return [id("1"), id("2"), id("3")].map(match).filter(Boolean);
  };
  const all = ["Steel 42-axe! _Sword1", "Sword Łódź 23", "Sword Łódź 41"];
  expect(matches(en, "")).toEqual(all);
  expect(matches(en, "!")).toEqual(all);
  expect(matches(en, "SWORD")).toEqual(all);
  expect(matches(en, "lodz 2")).toEqual(["Sword Łódź 23"]);
  expect(matches(en, "4 łó")).toEqual(["Sword Łódź 41"]);
  expect(matches(en, "3 łó")).toEqual([]);
  expect(matches(en, "Ме")).toEqual([]);
  expect(matches(ru, "Ме")).toEqual(["Меч Łódź 23", "Меч Łódź 41"]);
  expect(matches(ru, "меч 4")).toEqual(["Меч Łódź 41"]);
  expect(matches(ru, "sword lodz")).toEqual([]);
  expect(matches(en, "sword lodz")).toEqual(["Sword Łódź 23", "Sword Łódź 41"]);
});
