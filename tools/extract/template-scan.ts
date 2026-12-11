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
import { type FixedEntryRule, createTemplateLootReader } from "./loot-placements.ts";
import type { LootEntryDraft, LootIndex, LootTableDraft } from "./loot.ts";

const TEMPLATE_SUFFIX = ".w2ent";
const CREATURE_PREFIX = "_monster__";
const LOOT_PARAM_NAME = "CR4LootParam";
const INVENTORY_NAME = "CInventoryDefinition";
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
function namesText(bytes: Uint8Array): string {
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
  const people = new Map<
    number,
    { readonly file: number; readonly holders: Array<ReadonlyArray<InventoryEntry>> }
  >();
  const lootableHeld = new Set<string>();
  const unlootableHeld = new Set<string>();
  const counts = { templates: 0, fixed: 0, people: 0, nameless: 0, unread: 0 };
  const fileOf = (path: string, bundle: string, bytes: Uint8Array): number => {
    files.push({ bundle, depotPath: path, contentHash: contentHash(bytes) });
    return files.length - 1;
  };
  for (const resource of game.list(TEMPLATE_SUFFIX).toSorted((one, other) =>
    byPath(one.entry.path, other.entry.path),
  )) {
    const path = resource.entry.path;
    const bytes = game.read(path);
    const names = namesText(bytes);
    if (!names.includes(LOOT_PARAM_NAME) && !names.includes(INVENTORY_NAME)) continue;
    const template = read(path);
    if (template === undefined) continue;
    counts.templates++;
    counts.unread += template.inventoryUnread ?? 0;
    const inventory = template.inventory ?? [];
    for (const entry of inventory) {
      if (!loot.items.has(entry.item)) continue;
      (entry.lootable ? lootableHeld : unlootableHeld).add(entry.item);
    }
    const kept = inventory.filter(rule);
    const entityClass = template.entityClass ?? "";
    if (kept.length > 0 && FIXED_CONTAINER_CLASSES.has(entityClass)) {
      counts.fixed++;
      tables.push(fixedTable(path, fileOf(path, resource.bundle, bytes), kept));
    } else if (kept.length > 0 && ACTOR_CLASS.test(entityClass)) {
      const name = template.displayName;
      if (name === undefined || !hasText(name)) {
        counts.nameless++;
      } else {
        const known = people.get(name) ?? {
          file: fileOf(path, resource.bundle, bytes),
          holders: [],
        };
        known.holders.push(kept);
        people.set(name, known);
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
  for (const [name, { file, holders }] of [...people].toSorted(([one], [other]) => one - other)) {
    counts.people++;
    const id = `${PERSON_TABLE}${name}`;
    peopleTables.set(id, name);
    tables.push(personTable(id, file, holders));
  }
  const winners = new Map<string, number>();
  for (const [table, tally] of votes) {
    const [best] = [...tally].toSorted(
      ([oneId, one], [otherId, other]) =>
        other.all - one.all || other.own - one.own || oneId - otherId,
    );
    if (best !== undefined) winners.set(table, best[0]);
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

const NO_LEVEL = { min: 0, max: 0 };

function fixedTable(
  path: string,
  file: number,
  entries: ReadonlyArray<InventoryEntry>,
): LootTableDraft {
  const unique = [...new Map(entries.map((entry) => [entry.item, entry])).values()];
  return {
    name: path,
    file,
    rolls: { min: unique.length, max: unique.length },
    level: NO_LEVEL,
    chance: undefined,
    fixed: true,
    entries: unique.map(
      (entry): LootEntryDraft => ({
        item: entry.item,
        quantity: entry.quantity,
        level: NO_LEVEL,
        chance: entry.probability,
      }),
    ),
  };
}

/** One person's table: an item every template carries keeps its chance, one only some carry is `SOME_CARRY`. */
function personTable(
  id: string,
  file: number,
  holders: ReadonlyArray<ReadonlyArray<InventoryEntry>>,
): LootTableDraft {
  const items = new Map<string, { entry: InventoryEntry; holders: number }>();
  for (const held of holders) {
    for (const entry of new Map(held.map((each) => [each.item, each])).values()) {
      const known = items.get(entry.item);
      items.set(entry.item, { entry: known?.entry ?? entry, holders: (known?.holders ?? 0) + 1 });
    }
  }
  const entries = [...items.values()]
    .toSorted((one, other) => byPath(one.entry.item, other.entry.item))
    .map(
      ({ entry, holders: count }): LootEntryDraft => ({
        item: entry.item,
        quantity: entry.quantity,
        level: NO_LEVEL,
        chance: count === holders.length ? entry.probability : SOME_CARRY,
      }),
    );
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
