import { existsSync, readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { Schema } from "effect";
import { LocaleTag, type StringId } from "../../src/data/schema.ts";
import { type StringTable, readStringTable } from "./locales.ts";

const TABLE_SUFFIX = ".w3strings";

export const ENGLISH_TABLE = "en";

/** The browser locale tag of each text table, the table of the plan's Task 6. */
export const TABLE_TAGS: ReadonlyMap<string, LocaleTag> = new Map(
  (
    [
      ["ar", "ar"],
      ["br", "pt-BR"],
      ["cn", "zh-Hans"],
      ["cz", "cs"],
      ["de", "de"],
      ["en", "en"],
      ["es", "es-ES"],
      ["esmx", "es-419"],
      ["fr", "fr"],
      ["hu", "hu"],
      ["it", "it"],
      ["jp", "ja"],
      ["kr", "ko"],
      ["pl", "pl"],
      ["ru", "ru"],
      ["tr", "tr"],
      ["ua", "uk"],
      ["zh", "zh-Hant"],
    ] as const
  ).map(([table, tag]) => [table, Schema.decodeSync(LocaleTag)(tag)]),
);

// The tables the atlas ships; every other table found is only counted in the coverage report.
export const SHIPPED_TABLES: ReadonlyArray<string> = [ENGLISH_TABLE, "ru"];

/** One locale's text tables: the base game's first, then each expansion's by path. */
export interface LocaleTableFiles {
  readonly table: string;
  readonly tag: LocaleTag;
  readonly files: ReadonlyArray<string>;
}

export interface TableDiscovery {
  /** By table name, by code unit. */
  readonly tables: ReadonlyArray<LocaleTableFiles>;
  /** Text table files whose name is not in `TABLE_TAGS`, relative to the game root with `/`. */
  readonly unknown: ReadonlyArray<string>;
}

/** The table name and tag of a text table file name such as `esmx.w3strings`, in any letter case; `undefined` for any other name. */
export function tableOf(fileName: string): { table: string; tag: LocaleTag } | undefined {
  const lower = fileName.toLowerCase();
  if (!lower.endsWith(TABLE_SUFFIX)) return undefined;
  const table = lower.slice(0, -TABLE_SUFFIX.length);
  const tag = TABLE_TAGS.get(table);
  return tag === undefined ? undefined : { table, tag };
}

const directories = (dir: string): ReadonlyArray<string> =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => statSync(join(dir, name)).isDirectory())
        .toSorted()
        .map((name) => join(dir, name))
    : [];

const tableFiles = (dir: string): ReadonlyArray<string> =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((name) => name.toLowerCase().endsWith(TABLE_SUFFIX))
        .toSorted()
        .map((name) => join(dir, name))
    : [];

/**
 * The text tables of the game at `root`: `content/content0/*.w3strings`, then
 * each expansion's `dlc/<name>/content/*.w3strings`, which older builds kept
 * apart (docs/data-sources.md, Text tables). `mods` is never read.
 */
export function discoverTables(root: string): TableDiscovery {
  const files = [
    ...tableFiles(join(root, "content", "content0")),
    ...directories(join(root, "dlc")).flatMap((dlc) => tableFiles(join(dlc, "content"))),
  ];
  const tables = new Map<string, { tag: LocaleTag; files: Array<string> }>();
  const unknown: Array<string> = [];
  for (const file of files) {
    const name = file.slice(file.lastIndexOf(sep) + 1);
    const known = tableOf(name);
    if (known === undefined) {
      unknown.push(relative(root, file).split(sep).join("/"));
      continue;
    }
    const entry = tables.get(known.table) ?? { tag: known.tag, files: [] };
    entry.files.push(file);
    tables.set(known.table, entry);
  }
  return {
    tables: [...tables]
      .toSorted(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([table, { tag, files: paths }]) => ({ table, tag, files: paths })),
    unknown,
  };
}

/**
 * One table from several: an ID or key the first table has wins over a later
 * one, so an expansion table only adds what the base game's lacks. An empty
 * text counts as lacking, so a later table's text replaces it.
 */
export function mergeTables(
  tables: readonly [StringTable, ...ReadonlyArray<StringTable>],
): StringTable {
  const [first, ...rest] = tables;
  if (rest.length === 0) return first;
  const strings = new Map(first.strings);
  const keys = new Map(first.keys);
  for (const table of rest) {
    for (const [id, text] of table.strings)
      if ((strings.get(id) ?? "") === "") strings.set(id, text);
    for (const [hash, id] of table.keys) if (!keys.has(hash)) keys.set(hash, id);
  }
  return { ...first, strings, keys };
}

/** The tables of `files` read and merged by `mergeTables`; no files reads `fallback`, so a missing table is reported by its path. */
export function readLocaleTable(files: ReadonlyArray<string>, fallback: string): StringTable {
  const [first = fallback, ...rest] = files;
  return mergeTables([readStringTable(first), ...rest.map(readStringTable)]);
}

/**
 * The text of each ID English ships, from `table`. An ID the table lacks, or
 * holds empty where English has text, keeps the English text and is a fallback.
 */
export function localeStrings(
  english: ReadonlyMap<StringId, string>,
  table: StringTable,
): { readonly strings: ReadonlyMap<StringId, string>; readonly fallbacks: number } {
  const strings = new Map<StringId, string>();
  let fallbacks = 0;
  for (const [id, text] of english) {
    const own = table.strings.get(Number(id));
    if (own === undefined || (own === "" && text !== "")) {
      fallbacks += 1;
      strings.set(id, text);
    } else {
      strings.set(id, own);
    }
  }
  return { strings, fallbacks };
}
