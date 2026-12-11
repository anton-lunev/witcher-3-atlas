// One pass over the game's entity templates for what the loot stage needs from them
// (docs/data-sources.md, Fixed inventories and Loot givers): the fixed items of containers, the
// lootable items people carry, and the name each creature table's templates give it.
import { Order } from "effect";
import type { SourceFile } from "../../src/data/schema.ts";
import { contentHash } from "../hash.ts";
import { CR2W_TABLE_HEADERS_AT } from "./cr2w.ts";
import type { Game } from "./game.ts";
import {
  ACTOR_CLASS,
  FIXED_CONTAINER_CLASSES,
  type InventoryEntry,
  lootableItem,
} from "./inventories.ts";
import { type FixedEntryRule, createTemplateLootReader, fixedTableId } from "./loot-placements.ts";
import { MERCHANT_COMPONENTS } from "./merchants.ts";
import type { LootEntryDraft, LootIndex, LootTableDraft } from "./loot.ts";

const TEMPLATE_SUFFIX = ".w2ent";
const CREATURE_PREFIX = "_monster__";
const LOOT_PARAM_NAME = "CR4LootParam";
const INVENTORY_NAME = "CInventoryDefinition";
/** A names-table word every actor class holds (`CNewNPC`, `W3MonsterHuntNPC`); `CActor` itself is rare. */
const ACTOR_NAME = /NPC|CActor/;
/** Components that make an actor a merchant or a horse, whose inventory is stock or tack, not a drop. */
const NOT_A_DROP_COMPONENTS = [...MERCHANT_COMPONENTS, "W3HorseComponent"];
/** The player's own templates, Geralt's and Ciri's debug and release inventories among them. */
const PLAYER_FOLDER = /(?:^|\/)player_entities\//;
/** Where the game keeps its creatures' own templates, which win a tied vote over quest copies. */
export const MONSTER_FOLDER = "characters/npc_entities/monsters/";
/** The prefix of a person's table: the inventories of every template of one `displayName`. */
export const PERSON_TABLE = "npc ";
/** The chance written for an item only some templates of a name carry: `Unstated` (Fixed inventories). */
export const SOME_CARRY = -1;

/** What one template pass found. */
export interface TemplateScan {
  /** Tables to add to the loot index: fixed containers' by template path, people's by name. */
  readonly tables: ReadonlyArray<LootTableDraft>;
  readonly files: ReadonlyArray<SourceFile>;
  /** A person's table's `displayName` string ID, by table ID. */
  readonly people: ReadonlyMap<string, number>;
  /** The `displayName` the templates naming each `_monster__` table give it most often. */
  readonly votes: ReadonlyMap<string, number>;
  /** Items some inventory holds, every holder marking them unlootable. */
  readonly unlootable: ReadonlySet<string>;
  readonly counts: {
    readonly templates: number;
    readonly fixed: number;
    readonly people: number;
    readonly nameless: number;
    readonly unread: number;
  };
}

/** The names-table text of a resource, read without parsing it, to skip templates cheaply. */
export function namesText(bytes: Uint8Array): string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < CR2W_TABLE_HEADERS_AT + 8) return "";
  const offset = view.getUint32(CR2W_TABLE_HEADERS_AT, true);
  const size = view.getUint32(CR2W_TABLE_HEADERS_AT + 4, true);
  return new TextDecoder("latin1").decode(bytes.subarray(offset, offset + size));
}

/** The rule of the loot window, for an entry: stored lootable and an item it lists (Fixed inventories). */
export function lootableEntry(loot: LootIndex): FixedEntryRule {
  return (entry) => entry.lootable && lootableItem(loot.items.get(entry.item));
}

const byPath = Order.String;

/**
 * Reads every template of `game` whose names hold a loot parameter or an inventory definition,
 * through the loot stage's template reader, the rules of docs/data-sources.md, Fixed inventories:
 * a template of `FIXED_CONTAINER_CLASSES` with lootable entries (`lootableEntry`) gives a table of
 * its own path; the lootable entries of every actor template with a `displayName` the English table
 * names give one table per name; each `_monster__` table a template's parameters name gets one vote
 * for that template's `displayName`, a tie going to more votes from `MONSTER_FOLDER`, then to the
 * lowest string ID.
 */
export function scanTemplates(
  game: Game,
  loot: LootIndex,
  hasText: (stringId: number) => boolean,
): TemplateScan {
  const rule = lootableEntry(loot);
  const read = createTemplateLootReader(game, rule);
  const files: Array<SourceFile> = [];
  const tables: Array<LootTableDraft> = [];
  const votes = new Map<string, Map<number, { all: number; own: number }>>();
  // Every actor template of a name counts, so an item only some of them carry is no sure drop.
  const people = new Map<
    number,
    { file?: number; templates: number; readonly holders: Array<ReadonlyArray<InventoryEntry>> }
  >();
  const lootableHeld = new Set<string>();
  const unlootableHeld = new Set<string>();
  const counts = { templates: 0, fixed: 0, people: 0, nameless: 0, unread: 0 };
  const fileOf = (path: string, bundle: string, bytes: Uint8Array): number => {
    files.push({ bundle, depotPath: path, contentHash: contentHash(bytes) });
    return files.length - 1;
  };
  for (const resource of game
    .list(TEMPLATE_SUFFIX)
    .toSorted((one, other) => byPath(one.entry.path, other.entry.path))) {
    const path = resource.entry.path;
    const bytes = game.read(path);
    const names = namesText(bytes);
    const holds = names.includes(LOOT_PARAM_NAME) || names.includes(INVENTORY_NAME);
    if (!holds && !ACTOR_NAME.test(names)) continue;
    const template = read(path);
    if (template === undefined) continue;
    const entityClass = template.entityClass ?? "";
    const container = FIXED_CONTAINER_CLASSES.has(entityClass);
    const actor =
      ACTOR_CLASS.test(entityClass) &&
      !PLAYER_FOLDER.test(path) &&
      !NOT_A_DROP_COMPONENTS.some((component) => names.includes(component));
    if (actor && template.displayName !== undefined && hasText(template.displayName)) {
      const known = people.get(template.displayName) ?? { templates: 0, holders: [] };
      known.templates++;
      people.set(template.displayName, known);
    }
    if (!holds) continue;
    counts.templates++;
    counts.unread += template.inventoryUnread ?? 0;
    const inventory = template.inventory ?? [];
    // Only what a container or remains would hold is evidence that an item is never given.
    if (container || actor) {
      for (const entry of inventory) {
        if (!loot.items.has(entry.item)) continue;
        (entry.lootable ? lootableHeld : unlootableHeld).add(entry.item);
      }
    }
    const kept = inventory.filter(rule);
    if (kept.length > 0 && container) {
      counts.fixed++;
      const table = fixedTable(path, fileOf(path, resource.bundle, bytes), kept);
      if (tables.some((each) => each.name === table.name)) {
        throw new Error(`two fixed containers hash to ${table.name}; ${path} is one`);
      }
      tables.push(table);
    } else if (kept.length > 0 && actor) {
      const known =
        template.displayName === undefined ? undefined : people.get(template.displayName);
      if (known === undefined) {
        counts.nameless++;
      } else {
        known.file ??= fileOf(path, resource.bundle, bytes);
        known.holders.push(kept);
      }
    }
    const name = template.displayName;
    if (name === undefined || !hasText(name)) continue;
    const own = path.startsWith(MONSTER_FOLDER);
    const named = new Set(
      template.params.flatMap((param) =>
        param.tables.map(({ table }) => table).filter((table) => table.startsWith(CREATURE_PREFIX)),
      ),
    );
    for (const table of named) {
      const tally = votes.get(table) ?? new Map<number, { all: number; own: number }>();
      votes.set(table, tally);
      const count = tally.get(name) ?? { all: 0, own: 0 };
      tally.set(name, { all: count.all + 1, own: count.own + (own ? 1 : 0) });
    }
  }
  const peopleTables = new Map<string, number>();
  for (const [name, { file, templates, holders }] of [...people].toSorted(
    ([one], [other]) => one - other,
  )) {
    if (file === undefined) continue;
    counts.people++;
    const id = `${PERSON_TABLE}${name}`;
    peopleTables.set(id, name);
    tables.push(personTable(id, file, holders, templates));
  }
  const winners = new Map<string, number>();
  for (const [table, tally] of votes) {
    const best = votedName(tally);
    if (best !== undefined) winners.set(table, best);
  }
  return {
    tables,
    files,
    people: peopleTables,
    votes: winners,
    unlootable: new Set([...unlootableHeld].filter((item) => !lootableHeld.has(item))),
    counts,
  };
}

/**
 * The `displayName` a table's templates vote for: the most votes, a tie going to more votes from
 * `MONSTER_FOLDER` (`own`), then to the lowest string ID.
 */
export function votedName(
  tally: ReadonlyMap<number, { readonly all: number; readonly own: number }>,
): number | undefined {
  const [best] = [...tally].toSorted(
    ([oneId, one], [otherId, other]) =>
      other.all - one.all || other.own - one.own || oneId - otherId,
  );
  return best?.[0];
}

const NO_LEVEL = { min: 0, max: 0 };

/**
 * One entry per item: an item a template lists twice keeps the higher chance (no stored chance
 * always gives it) and the wider quantity, as `personTable` merges the templates of a name.
 */
export function mergeRepeats(
  entries: ReadonlyArray<InventoryEntry>,
): ReadonlyArray<InventoryEntry> {
  const merged = new Map<string, InventoryEntry>();
  for (const entry of entries) {
    const known = merged.get(entry.item);
    merged.set(
      entry.item,
      known === undefined
        ? entry
        : {
            item: entry.item,
            quantity: {
              min: Math.min(known.quantity.min, entry.quantity.min),
              max: Math.max(known.quantity.max, entry.quantity.max),
            },
            probability:
              known.probability === undefined || entry.probability === undefined
                ? undefined
                : Math.max(known.probability, entry.probability),
            lootable: known.lootable || entry.lootable,
          },
    );
  }
  return [...merged.values()];
}

function fixedTable(
  path: string,
  file: number,
  entries: ReadonlyArray<InventoryEntry>,
): LootTableDraft {
  const unique = mergeRepeats(entries);
  return {
    name: fixedTableId(path),
    file,
    rolls: { min: unique.length, max: unique.length },
    level: NO_LEVEL,
    chance: undefined,
    fixed: true,
    entries: unique.map((entry): LootEntryDraft => ({
      item: entry.item,
      quantity: entry.quantity,
      level: NO_LEVEL,
      chance: entry.probability,
    })),
  };
}

/**
 * One person's table: an item each of the name's `templates` carries alike keeps its chance; one
 * only some carry, or carried with another chance or quantity, is `SOME_CARRY`.
 */
export function personTable(
  id: string,
  file: number,
  holders: ReadonlyArray<ReadonlyArray<InventoryEntry>>,
  templates: number,
): LootTableDraft {
  const items = new Map<string, Array<InventoryEntry>>();
  for (const held of holders) {
    for (const entry of mergeRepeats(held)) {
      items.set(entry.item, [...(items.get(entry.item) ?? []), entry]);
    }
  }
  const same = (one: InventoryEntry, other: InventoryEntry) =>
    one.probability === other.probability &&
    one.quantity.min === other.quantity.min &&
    one.quantity.max === other.quantity.max;
  const entries = [...items]
    .toSorted(([one], [other]) => byPath(one, other))
    .map(([item, carried]): LootEntryDraft => {
      const [first] = carried as [InventoryEntry, ...Array<InventoryEntry>];
      const sure = carried.length === templates && carried.every((each) => same(each, first));
      return {
        item,
        quantity: {
          min: Math.min(...carried.map((each) => each.quantity.min)),
          max: Math.max(...carried.map((each) => each.quantity.max)),
        },
        level: NO_LEVEL,
        chance: sure ? first.probability : SOME_CARRY,
      };
    });
  return {
    name: id,
    file,
    rolls: { min: entries.length, max: entries.length },
    level: NO_LEVEL,
    chance: undefined,
    fixed: true,
    entries,
  };
}

/** `loot` with the scan's tables and their files added after its own. */
export function withTemplateTables(loot: LootIndex, scan: TemplateScan): LootIndex {
  const offset = loot.files.length;
  const tables = new Map(loot.tables);
  let added = 0;
  for (const table of scan.tables) {
    if (tables.has(table.name)) continue;
    tables.set(table.name, { ...table, file: table.file + offset });
    added++;
  }
  return {
    ...loot,
    files: [...loot.files, ...scan.files],
    tables,
    tablesRead: loot.tablesRead + added,
    templates: scan,
  };
}

/**
 * `loot` without the fixed containers' tables no placed source draws from, and without the files
 * only they name: nothing reads them (Fixed inventories). `dropped` counts them.
 */
export function withoutUnplaced(
  loot: LootIndex,
  used: ReadonlySet<string>,
): { readonly index: LootIndex; readonly dropped: number } {
  const unplaced = (table: LootTableDraft) =>
    table.fixed === true && !table.name.startsWith(PERSON_TABLE) && !used.has(table.name);
  const kept = [...loot.tables].filter(([, table]) => !unplaced(table));
  const dropped = loot.tables.size - kept.length;
  if (dropped === 0) return { index: loot, dropped };
  const orphaned = new Set([...loot.tables.values()].filter(unplaced).map((table) => table.file));
  for (const [, table] of kept) orphaned.delete(table.file);
  const remap = new Map<number, number>();
  const files = loot.files.filter((_, at) => {
    if (orphaned.has(at)) return false;
    remap.set(at, remap.size);
    return true;
  });
  return {
    index: {
      ...loot,
      files,
      tables: new Map(
        kept.map(([name, table]) => [
          name,
          { ...table, file: remap.get(table.file) ?? table.file },
        ]),
      ),
      tablesRead: loot.tablesRead - dropped,
    },
    dropped,
  };
}
