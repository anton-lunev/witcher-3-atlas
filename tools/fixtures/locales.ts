/** The fixture's Russian texts; every other fixture string keeps its English text in the `ru` table. */
export const RUSSIAN_TEXTS: ReadonlyMap<number, string> = new Map([
  [175619, "Трактирщик фикстуры"],
  [9000000, "Фикстурный край"],
  [9000400, "Поручение фикстуры"],
  [9000740, "Грифонья броня фикстуры"],
]);

/** Strings the `ru` table lacks, so the extract falls back to English: a strings file text and an item strings text. */
export const RUSSIAN_MISSING: ReadonlySet<number> = new Set([9000001, 9000742]);

/** The language key of the Russian table, docs/data-sources.md, Text tables. */
export const RUSSIAN_LANGUAGE_KEY = 0x63481486;
