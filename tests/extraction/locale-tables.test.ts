import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { StringId } from "../../src/data/schema.ts";
import {
  ENGLISH_TABLE,
  SHIPPED_TABLES,
  TABLE_TAGS,
  discoverTables,
  localeStrings,
  mergeTables,
  readLocaleTable,
  tableOf,
} from "../../tools/extract/locale-tables.ts";
import { ENGLISH_LANGUAGE_KEY, type StringTable } from "../../tools/extract/locales.ts";
import { writeStringTable } from "../../tools/fixtures/write-string-table.ts";
import { tempDir } from "./helpers.ts";

const id = (value: number) => Schema.decodeSync(StringId)(String(value));
const table = (
  strings: ReadonlyArray<readonly [number, string]>,
  keys: ReadonlyArray<readonly [number, number]> = [],
): StringTable => ({
  version: 164,
  languageKey: 0,
  strings: new Map(strings),
  keys: new Map(keys),
});
const touch = (file: string, bytes: Uint8Array = new Uint8Array(0)) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
};

test("each of the 18 tables maps to the plan's locale tag", () => {
  expect(Object.fromEntries(TABLE_TAGS)).toEqual({
    ar: "ar",
    br: "pt-BR",
    cn: "zh-Hans",
    cz: "cs",
    de: "de",
    en: "en",
    es: "es-ES",
    esmx: "es-419",
    fr: "fr",
    hu: "hu",
    it: "it",
    jp: "ja",
    kr: "ko",
    pl: "pl",
    ru: "ru",
    tr: "tr",
    ua: "uk",
    zh: "zh-Hant",
  });
  expect(tableOf("esmx.w3strings")).toEqual({ table: "esmx", tag: "es-419" });
  expect(tableOf("cn.w3strings")).toEqual({ table: "cn", tag: "zh-Hans" });
});

test("a table name that is not one of the 18, or another file, has no tag", () => {
  expect(tableOf("xx.w3strings")).toBeUndefined();
  expect(tableOf("EN.w3strings")).toBeUndefined();
  expect(tableOf("en.txt")).toBeUndefined();
  expect(tableOf(".w3strings")).toBeUndefined();
});

test("the shipped tables are known tables, English first", () => {
  expect(SHIPPED_TABLES[0]).toBe(ENGLISH_TABLE);
  expect(SHIPPED_TABLES.every((name) => TABLE_TAGS.has(name))).toBe(true);
  expect(new Set(SHIPPED_TABLES).size).toBe(SHIPPED_TABLES.length);
});

test("tables are found in content0 and each expansion, and unknown names are listed apart", () => {
  const root = tempDir("atlas-tables-");
  for (const file of [
    "content/content0/ru.w3strings",
    "content/content0/en.w3strings",
    "content/content0/xx.w3strings",
    "content/content0/readme.txt",
    "dlc/ep1/content/en.w3strings",
    "dlc/bob/content/en.w3strings",
    "dlc/bob/content/ru.w3strings",
    "mods/modSomething/content/de.w3strings",
    "content/content1/de.w3strings",
  ]) {
    touch(join(root, file));
  }
  const found = discoverTables(root);
  expect(found.unknown).toEqual(["content/content0/xx.w3strings"]);
  expect(
    found.tables.map(({ table: name, tag, files }) => ({
      name,
      tag,
      files: files.map((file) => file.slice(root.length + 1).replaceAll("\\", "/")),
    })),
  ).toEqual([
    {
      name: "en",
      tag: "en",
      files: [
        "content/content0/en.w3strings",
        "dlc/bob/content/en.w3strings",
        "dlc/ep1/content/en.w3strings",
      ],
    },
    {
      name: "ru",
      tag: "ru",
      files: ["content/content0/ru.w3strings", "dlc/bob/content/ru.w3strings"],
    },
  ]);
});

test("a game with no text tables finds none", () => {
  expect(discoverTables(tempDir("atlas-tables-"))).toEqual({ tables: [], unknown: [] });
});

test("an expansion table adds what the base game's lacks, and the base game's text wins", () => {
  const merged = mergeTables([
    table(
      [
        [1, "base"],
        [2, "two"],
      ],
      [[10, 1]],
    ),
    table(
      [
        [1, "expansion"],
        [3, "three"],
      ],
      [
        [10, 3],
        [11, 3],
      ],
    ),
  ]);
  expect([...merged.strings]).toEqual([
    [1, "base"],
    [2, "two"],
    [3, "three"],
  ]);
  expect([...merged.keys]).toEqual([
    [10, 1],
    [11, 3],
  ]);
});

test("the files of a locale are read in order and merged", () => {
  const root = tempDir("atlas-tables-");
  const base = join(root, "content/content0/en.w3strings");
  const expansion = join(root, "dlc/ep1/content/en.w3strings");
  touch(
    base,
    writeStringTable({
      languageKey: ENGLISH_LANGUAGE_KEY,
      strings: [{ id: 1, text: "Base" }],
      keys: [],
    }),
  );
  touch(
    expansion,
    writeStringTable({
      languageKey: ENGLISH_LANGUAGE_KEY,
      strings: [{ id: 2, text: "Hearts" }],
      keys: [],
    }),
  );
  expect([...readLocaleTable([base, expansion], base).strings]).toEqual([
    [1, "Base"],
    [2, "Hearts"],
  ]);
});

test("a locale holds exactly the English IDs, and a missing or empty text falls back to English", () => {
  const english = new Map([
    [id(1), "One"],
    [id(2), "Two"],
    [id(3), "Three"],
    [id(4), ""],
  ]);
  const { strings, fallbacks } = localeStrings(
    english,
    table([
      [1, "Один"],
      [3, ""],
      [4, ""],
      [5, "Пять"],
    ]),
  );
  expect([...strings]).toEqual([
    [id(1), "Один"],
    [id(2), "Two"],
    [id(3), "Three"],
    [id(4), ""],
  ]);
  expect(fallbacks).toBe(2);
});
