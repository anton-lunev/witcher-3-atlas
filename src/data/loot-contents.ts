import type { ContainerDetails } from "./catalog.ts";
import type { CountRange, LootEntry, LootFile, LootTable, LootTableId } from "./schema.ts";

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
  if (template === undefined) return { guaranteed, possible, pools };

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
      for (const entry of entriesAtLevel(table, table.entries)) {
        // An entry of 0 can never be had: the game's Gwent card tables carry one of Orens, with 0 rolls.
        if (entry.quantity.max === 0) continue;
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
  return { guaranteed, possible, pools };
}
