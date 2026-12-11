// Who gives a loot table's items (docs/data-sources.md, Loot givers), by the file that defines the
// table and its name: a creature's drop, a quest's loot, a shop's stock or a container's pool.
import { Schema } from "effect";
import { type BestiaryId, type LootGiver, QuestId } from "../../src/data/schema.ts";
import type { LootIndex } from "./loot.ts";
import { journalsByCode, type QuestJournal } from "./quest-items.ts";
import { questCode } from "./quest-starts.ts";
import type { ExtractContext } from "./run.ts";

const CREATURE_FILE = /def_loot_(?:monsters|animals)\.xml$/;
const QUEST_FILE = /def_loot_quests?\.xml$/;
const SHOP_FILE = /(?:def_loot_shops|_shop)\.xml$/;
const CONTAINER_FILE = /def_loot_(?:containers|livingworld|living_world|treasurehunt|unique)\.xml$/;
const HERB_FILE = /def_loot_herbs\.xml$/;
const CREATURE_PREFIX = "_monster__";
// A table every creature of a kind adds to its own, such as `_monster_add__Mutagens_lesser`.
const ADD_ON_PREFIX = "_monster_add__";
// A nest's own pool, such as `_monster__Kikimore_Nest`: a container's, though named as a creature's.
const NEST_SUFFIX = /_Nest$/i;
// A quest or living-world code in front of a creature's name: `q701_Bruxa`, `lw_kenny`.
const CODE_PREFIX = /^(?:[a-z]+\d+[a-z]?|lw)\s+/i;

const decodeQuestId = Schema.decodeSync(QuestId);

// "blackSpiderBoss" → "black Spider Boss", "Panther_guardian" → "Panther guardian".
export function readableCreature(table: string): string {
  const bare = table.startsWith(CREATURE_PREFIX) ? table.slice(CREATURE_PREFIX.length) : table;
  return bare
    .replaceAll("_", " ")
    .replaceAll(/([a-z])([A-Z])/g, "$1 $2")
    .replace(CODE_PREFIX, "")
    .trim();
}

const capitalised = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** What the template pass adds to the givers (docs/data-sources.md, Fixed inventories). */
export interface TemplateNames {
  /** The voted `displayName` of each `_monster__` table. */
  readonly votes: ReadonlyMap<string, number>;
  /** A person's table's `displayName`, by table ID. */
  readonly people: ReadonlyMap<string, number>;
  /** The tables a placed herb draws from. */
  readonly herbs: ReadonlySet<string>;
  // The bestiary entries whose templates name each table (docs/data-sources.md, Bestiary).
  readonly bestiary?: ReadonlyMap<string, ReadonlyArray<BestiaryId>>;
}

const NO_NAMES: TemplateNames = { votes: new Map(), people: new Map(), herbs: new Set() };

/**
 * The giver of each table of `index`. A creature's `_monster__` table stays the creature's when a
 * container also draws from it (a corpse holds the drop). Any other table a container draws from
 * (`containerTables`) is a container's pool, whatever file defines it: a nest's tables sit with the
 * creatures'. A creature table is named by its templates' vote (`names.votes`), marked for the
 * strings file, else by a readable form of its ID; a person's table by its `displayName`. A quest
 * table's quest is the one journal its code names. A herb table no placed herb draws from is a
 * herb's.
 */
export function lootGivers(
  context: ExtractContext,
  index: LootIndex,
  containerTables: ReadonlySet<string>,
  journals: ReadonlyArray<QuestJournal>,
  names: TemplateNames = NO_NAMES,
): ReadonlyMap<string, LootGiver> {
  const byCode = journalsByCode(journals);
  const givers = new Map<string, LootGiver>();
  const named = (
    stringId: number | undefined,
    fallback: string,
    bestiary: ReadonlyArray<BestiaryId> = [],
  ): LootGiver => {
    const nameStringId = stringId === undefined ? undefined : context.useString(stringId);
    const text = stringId === undefined ? undefined : context.english.strings.get(stringId);
    return {
      _tag: "Creature",
      name: text ?? capitalised(fallback),
      ...(nameStringId === undefined ? {} : { nameStringId }),
      ...(bestiary.length === 0 ? {} : { bestiary }),
    };
  };
  for (const table of index.tables.values()) {
    const file = index.files[table.file]?.depotPath ?? "";
    const person = names.people.get(table.name);
    const creature =
      CREATURE_FILE.test(file) &&
      !table.name.startsWith(ADD_ON_PREFIX) &&
      !NEST_SUFFIX.test(table.name) &&
      (table.name.startsWith(CREATURE_PREFIX) || !containerTables.has(table.name));
    const giver = ((): LootGiver | undefined => {
      if (person !== undefined) return named(person, table.name);
      if (!creature && containerTables.has(table.name)) return { _tag: "Container" };
      if (CREATURE_FILE.test(file) && table.name.startsWith(ADD_ON_PREFIX))
        return { _tag: "ManyCreatures" };
      // A nest's pool no placed container draws from still names a nest's loot.
      if (CREATURE_FILE.test(file) && NEST_SUFFIX.test(table.name)) return { _tag: "Container" };
      if (creature) {
        return named(
          names.votes.get(table.name),
          readableCreature(table.name),
          names.bestiary?.get(table.name),
        );
      }
      if (QUEST_FILE.test(file)) {
        const quests = byCode.get(questCode(table.name) ?? "") ?? [];
        const quest = quests.length === 1 ? quests[0] : undefined;
        return { _tag: "Quest", ...(quest === undefined ? {} : { quest: decodeQuestId(quest) }) };
      }
      if (SHOP_FILE.test(file) || table.name.includes("_store_")) return { _tag: "Shop" };
      if (CONTAINER_FILE.test(file)) return { _tag: "Container" };
      if (HERB_FILE.test(file) && !names.herbs.has(table.name)) return { _tag: "Herb" };
      return undefined;
    })();
    if (giver !== undefined) givers.set(table.name, giver);
  }
  return givers;
}
