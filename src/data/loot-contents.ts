import type { ContainerDetails } from "./catalog.ts";
import type { CountRange, LootEntry, LootFile, LootTable, LootTableId, QuestId } from "./schema.ts";

const CERTAIN_CHANCE = 100;
const ALL = -1;

function takesAll(pick: CountRange | undefined, available: number): boolean {
  return pick === undefined || pick.min === ALL || pick.min >= available;
}

export function entriesAtLevel(
  table: LootTable,
  entries: ReadonlyArray<LootEntry>,
): ReadonlyArray<LootEntry> {
  return entries.flatMap((entry) => {
    const minLevel = Math.max(entry.minLevel ?? 0, table.minLevel ?? 0);
    const maxLevel = Math.min(entry.maxLevel ?? Infinity, table.maxLevel ?? Infinity);
    return minLevel > maxLevel
      ? []
      : [
          {
            ...entry,
            ...(minLevel > 0 ? { minLevel } : {}),
            ...(Number.isFinite(maxLevel) ? { maxLevel } : {}),
          },
        ];
  });
}

// docs/ui.md 6.8 and 6.22: a draw that can never give anything is listed nowhere, on a card or in
// an item view (owner ruling, 2026-12-12). A carried inventory's entries are given on their own, so
// its rolls say nothing.
export function canGive(table: LootTable, entry: LootEntry): boolean {
  if (entry.quantity.max <= 0) return false;
  if (entry.odds._tag === "Stated" && entry.odds.value <= 0) return false;
  if (table.chance !== undefined && table.chance <= 0) return false;
  if (entry.odds._tag === "Pool" && table.fixed !== true && table.rolls.max <= 0) return false;
  const low = Math.max(entry.minLevel ?? 0, table.minLevel ?? 0);
  return low <= Math.min(entry.maxLevel ?? Infinity, table.maxLevel ?? Infinity);
}

export function lootIndex(file: LootFile | undefined) {
  return {
    items: new Map(file?.items.map((item) => [item.id, item])),
    tables: new Map(file?.tables.map((table) => [table.id, table])),
  };
}

export function contentsOf(details: ContainerDetails, tables: ReadonlyMap<LootTableId, LootTable>) {
  const { container, file } = details;
  const template = file.templates[container.template];
  const guaranteed: Array<LootEntry> = [];
  const possible: Array<LootEntry> = [];
  const pools: Array<{
    readonly id: string;
    readonly rolls: CountRange;
    readonly entries: ReadonlyArray<LootEntry>;
  }> = [];
  // What a quest puts in the container, by quest; a table that names no quest joins the others like it.
  const placed: Array<{ readonly quest: QuestId | undefined; readonly entries: Array<LootEntry> }> =
    [];
  for (const id of container.placed ?? []) {
    const table = tables.get(id);
    if (table === undefined) continue;
    const quest = table.giver?._tag === "Quest" ? table.giver.quest : undefined;
    const group = placed.find((each) => each.quest === quest);
    const entries = table.entries.filter((entry) => canGive(table, entry));
    if (group === undefined) placed.push({ quest, entries: [...entries] });
    else group.entries.push(...entries);
  }
  if (template === undefined) return { guaranteed, possible, pools, placed };

  const allParams = takesAll(container.pick ?? template.pick, template.params.length);
  for (const [index, param] of template.params.entries()) {
    const guaranteedParam =
      (allParams || param.alwaysPresent) && takesAll(param.use, param.tables.length);
    for (const [offset, ref] of param.tables.entries()) {
      const table = tables.get(ref.table);
      if (table === undefined) continue;
      const certain =
        guaranteedParam &&
        (ref.chance ?? CERTAIN_CHANCE) >= CERTAIN_CHANCE &&
        (table.chance ?? CERTAIN_CHANCE) >= CERTAIN_CHANCE;
      const pool: Array<LootEntry> = [];
      // The game's Gwent card tables carry one entry of 0 Orens, with 0 rolls.
      for (const entry of entriesAtLevel(
        table,
        table.entries.filter((entry) => canGive(table, entry)),
      )) {
        switch (entry.odds._tag) {
          case "Guaranteed":
            (certain ? guaranteed : possible).push(entry);
            break;
          case "Pool":
            pool.push(entry);
            break;
          case "Stated":
          case "Unstated":
            possible.push(entry);
            break;
        }
      }
      if (pool.length > 0 && table.rolls.max > 0) {
        pools.push({
          id: `${index}:${offset}`,
          rolls: certain ? table.rolls : { min: 0, max: table.rolls.max },
          entries: pool,
        });
      }
    }
  }
  return { guaranteed, possible, pools, placed };
}
