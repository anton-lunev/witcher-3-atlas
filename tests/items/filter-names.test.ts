import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId, StringsFile } from "../../src/data/schema.ts";
import { namedItemText } from "../../src/data/names.ts";
import { filterNames } from "../../src/items/browse.ts";
import { matchesFilter } from "../../src/quests/model.ts";

test("cached catalogue word prefixes match the journal filter after text and language changes", () => {
  const ids = Array.from({ length: 100 }, (_, i) => Schema.decodeSync(StringId)(String(1000 + i)));
  for (const locale of ["en", "ru"]) {
    const strings = Schema.decodeSync(StringsFile)({
      locale,
      strings: Object.fromEntries(
        ids.map((id, i) => [
          id,
          i % 2 === 0
            ? "Steel 42-axe! _Sword1"
            : `<b>${locale === "en" ? "Sword" : "Меч"}</b> Łódź ${i}`,
        ]),
      ),
    });
    for (const text of [
      "",
      "s",
      "Ме",
      "lodz 2",
      "3 łó",
      "!",
      "меч 4",
      "SWORD",
      "sword lodz",
      "missing",
    ]) {
      const match = filterNames(strings, text);
      for (const id of ids) {
        const name = namedItemText(strings, id)!;
        expect(match(id)).toEqual(matchesFilter(name, text) ? name : undefined);
      }
    }
  }
});
