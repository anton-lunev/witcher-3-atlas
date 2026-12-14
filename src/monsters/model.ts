// No browser import: the unit tests run this module in Node.
import { memoize } from "effect/Function";
import type { TFunction } from "i18next";
import { entriesAtLevel } from "../data/loot-contents.ts";
import { plainGameText, textOf } from "../data/names.ts";
import type {
  BestiaryEntry,
  BestiaryFamily,
  BestiaryFile,
  BestiaryId,
  BestiaryWeakness,
  CountRange,
  ItemCatalogFile,
  ItemId,
  LootEntry,
  LootTable,
  LootTableId,
  MonsterCondition,
  MonsterSpawn,
  MonstersFile,
  StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type { TipItem } from "../ui/ItemList.tsx";

// The game's monster symbol, which stands in for an entry the extract ships no icon for
// (docs/ui.md section 6.29, Bestiary icons).
export const MONSTER_SYMBOL = "MonsterNest";

const catalogById = memoize(
  (catalog: ItemCatalogFile): ReadonlyMap<ItemId, TipItem> =>
    new Map(catalog.items.map((item) => [item.id, item])),
);

// The loot file names only items a placed source draws (docs/data-sources.md, Loot definitions),
// so a weakness or a creature's drop is named by the item catalogue, as in the item view.
export const unnamedIn = (loot: ReadonlyMap<ItemId, TipItem>, id: ItemId): boolean =>
  loot.get(id)?.nameStringId === undefined;

// The items by ID: the loot file's when it names them, else the catalogue's, else the loot file's.
export function namedItems(
  ids: ReadonlyArray<ItemId>,
  loot: ReadonlyMap<ItemId, TipItem>,
  catalog: ItemCatalogFile | undefined,
): ReadonlyMap<ItemId, TipItem> {
  const items = new Map<ItemId, TipItem>();
  for (const id of ids) {
    const own = loot.get(id);
    const listed = catalog && unnamedIn(loot, id) ? catalogById(catalog).get(id) : undefined;
    if (listed === undefined) {
      if (own !== undefined) items.set(id, own);
      continue;
    }
    const quest = listed.questId;
    const questTitleStringId =
      quest === undefined
        ? undefined
        : catalog?.quests.find((each) => each.id === quest)?.titleStringId;
    items.set(id, questTitleStringId === undefined ? listed : { ...listed, questTitleStringId });
  }
  return items;
}

export interface BestiaryIndex {
  readonly file: BestiaryFile;
  readonly entries: ReadonlyMap<BestiaryId, BestiaryEntry>;
}

export const bestiaryIndex = memoize((file: BestiaryFile): BestiaryIndex => ({
  file,
  entries: new Map(file.entries.map((entry) => [entry.id, entry])),
}));

export const familyOf = (
  index: BestiaryIndex,
  entry: BestiaryEntry | undefined,
): BestiaryFamily | undefined =>
  entry?.family === undefined ? undefined : index.file.families[entry.family];

// The entry's name, else its script tag, which is all an entry without English text has.
export function entryName(
  entry: BestiaryEntry,
  strings: StringsFile | undefined,
  fallback = entry.tag,
): string {
  const text = textOf(strings, entry.nameStringId);
  return text === undefined ? fallback : plainGameText(text).trim() || fallback;
}

export function familyName(
  family: BestiaryFamily | undefined,
  strings: StringsFile | undefined,
): string | undefined {
  const text = textOf(strings, family?.nameStringId);
  return text === undefined ? undefined : plainGameText(text);
}

export const weaknessItems = (weaknesses: ReadonlyArray<BestiaryWeakness>): ReadonlyArray<ItemId> =>
  weaknesses.flatMap((weakness) => (weakness._tag === "Item" ? [weakness.item] : []));

export function missingEntryText(
  index: BestiaryIndex | undefined,
  failed: boolean,
  t: TFunction,
): string {
  if (failed) return t("monster.browse.failed");
  return index === undefined ? t("monster.browse.loading") : t("monster.view.unknown");
}

const SIGN_LABEL = {
  Aard: "monster.sign.Aard",
  Axii: "monster.sign.Axii",
  Igni: "monster.sign.Igni",
  Quen: "monster.sign.Quen",
  Yrden: "monster.sign.Yrden",
} as const;

export function signName(
  sign: Extract<BestiaryWeakness, { readonly _tag: "Sign" }>,
  strings: StringsFile | undefined,
  t: TFunction,
): string {
  const label = textOf(strings, sign.labelStringId);
  return label === undefined ? t(SIGN_LABEL[sign.sign]) : plainGameText(label);
}

export function monsterControlNames(names: ReadonlyArray<string>, t: TFunction, language: string) {
  return distinctMonsterNames(names, (name, number) =>
    t("monster.numbered", { name, number: formatNumber(number, language) }),
  );
}

export function distinctMonsterNames(
  names: ReadonlyArray<string>,
  numbered: (name: string, number: number) => string,
): ReadonlyArray<string> {
  const shared = new Set<string>();
  const seen = new Map<string, number>();
  for (const name of names) {
    if (seen.has(name)) shared.add(name);
    seen.set(name, 0);
  }
  return names.map((name) => {
    if (!shared.has(name)) return name;
    const number = (seen.get(name) ?? 0) + 1;
    seen.set(name, number);
    return numbered(name, number);
  });
}

// A spawn hides when every one of its entries' families is hidden; an entry with no family never
// hides (docs/ui.md section 6.28).
export function spawnShown(
  spawn: MonsterSpawn,
  index: BestiaryIndex,
  hidden: ReadonlyArray<string>,
): boolean {
  return spawn.entries.some(({ entry }) => {
    const family = familyOf(index, index.entries.get(entry));
    return family === undefined || !hidden.includes(family.id);
  });
}

interface FamilyCount {
  readonly family: BestiaryFamily;
  readonly spawns: number;
}

// The region's spawns of each family, in the bestiary's family order; a spawn of two families
// counts in both.
export const familyCounts = memoize((file: MonstersFile) =>
  memoize((index: BestiaryIndex): ReadonlyArray<FamilyCount> => {
    const counts = new Map<number, number>();
    for (const spawn of file.spawns) {
      const families = new Set(
        spawn.entries.flatMap(({ entry }) => index.entries.get(entry)?.family ?? []),
      );
      for (const family of families) counts.set(family, (counts.get(family) ?? 0) + 1);
    }
    return index.file.families.flatMap((family, position) => {
      const spawns = counts.get(position);
      return spawns === undefined ? [] : [{ family, spawns }];
    });
  }),
);

type TimeSlot = Extract<MonsterCondition, { readonly _tag: "TimeSlot" }>;

export const timeSlotOf = (spawn: MonsterSpawn): TimeSlot | undefined =>
  spawn.conditions.find((condition): condition is TimeSlot => condition._tag === "TimeSlot");

// Game seconds of the day; a slot that ends before it begins runs through midnight.
const DAY = 24 * 60 * 60;
const DUSK = 18 * 60 * 60;
const DAWN = 6 * 60 * 60;
// 86,400 is the same midnight as 0, so a slot to 24:00 is one to 00:00 (owner, 2026-12-12, D20).
export const isNight = ({ begin, end }: TimeSlot): boolean =>
  end % DAY < begin % DAY && begin % DAY >= DUSK && end % DAY <= DAWN;
export const minutesOfDay = (seconds: number): number => Math.floor((seconds % DAY) / 60);

export interface LevelRange {
  readonly level: number;
  readonly levelMax: number | undefined;
}

export const levelOf = (entry: MonsterSpawn["entries"][number]): LevelRange | undefined =>
  entry.level === undefined ? undefined : { level: entry.level, levelMax: entry.levelMax };

export const entryLevel = ({ levels }: BestiaryEntry): LevelRange | undefined =>
  levels === undefined ? undefined : { level: levels.min, levelMax: levels.max };

export const monsterLevelText = (level: LevelRange | undefined, t: TFunction, language: string) =>
  level === undefined
    ? t("monster.browse.levelUnknown")
    : t("monster.level", { level: levelLabel(level, t, language) });

export function levelLabel(
  { level, levelMax }: LevelRange,
  t: TFunction,
  language: string,
): string {
  const min = formatNumber(level, language);
  return levelMax === undefined || levelMax === level
    ? min
    : t("catalog.range", { min, max: formatNumber(levelMax, language) });
}

// The level enemy upscaling gives against the player's level P: max(base, P), exact for the
// common ability level 1 (docs/data-sources.md, Bestiary, Level). Undefined when P raises nothing.
export function upscaledLevel(level: LevelRange, player: number): LevelRange | undefined {
  if (player <= level.level) return undefined;
  const highest = Math.max(level.levelMax ?? level.level, player);
  return { level: player, levelMax: highest === player ? undefined : highest };
}

interface Drops {
  readonly guaranteed: ReadonlyArray<LootEntry>;
  readonly possible: ReadonlyArray<LootEntry>;
  readonly pools: ReadonlyArray<{
    readonly id: LootTableId;
    readonly rolls: CountRange;
    readonly entries: ReadonlyArray<LootEntry>;
  }>;
}

const CERTAIN_CHANCE = 100;

// What a kill can leave, by the same odds a container's contents use (docs/ui.md section 6.8).
// A table in `uncertain` is one some template of the entry does not always drop.
export function dropsOf(
  ids: ReadonlyArray<LootTableId>,
  tables: ReadonlyMap<LootTableId, LootTable>,
  uncertain: ReadonlyArray<LootTableId> = [],
): Drops {
  const guaranteed: Array<LootEntry> = [];
  const possible: Array<LootEntry> = [];
  const pools: Array<Drops["pools"][number]> = [];
  for (const id of ids) {
    const table = tables.get(id);
    if (table === undefined) continue;
    const certain = (table.chance ?? CERTAIN_CHANCE) >= CERTAIN_CHANCE && !uncertain.includes(id);
    const pool: Array<LootEntry> = [];
    for (const entry of entriesAtLevel(table, table.entries)) {
      if (entry.quantity.max === 0) continue;
      if (entry.odds._tag === "Pool") pool.push(entry);
      else if (entry.odds._tag === "Guaranteed" && certain) guaranteed.push(entry);
      else possible.push(entry);
    }
    if (pool.length > 0 && table.rolls.max > 0) {
      pools.push({
        id,
        rolls: certain ? table.rolls : { min: 0, max: table.rolls.max },
        entries: pool,
      });
    }
  }
  return { guaranteed, possible, pools };
}

// The paragraphs a card shows: every one once spoilers are on; else a save's unlocked ones, or
// without a save the first (docs/ui.md section 6.28).
export function shownParagraphs(
  entry: BestiaryEntry,
  unlocked: ReadonlySet<string> | undefined,
  spoilers: boolean,
): { readonly shown: BestiaryEntry["descriptions"]; readonly hidden: number } {
  const all = entry.descriptions;
  const shown = spoilers
    ? all
    : unlocked === undefined
      ? all.slice(0, 1)
      : all.filter(({ guid }) => unlocked.has(guid));
  return { shown, hidden: all.length - shown.length };
}
