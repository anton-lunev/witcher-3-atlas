// One pass over the game's templates for the bestiary (docs/data-sources.md, Bestiary): each NPC
// template's entry by the kill rule, and the loot tables that entry's templates drop.
import { Order } from "effect";
import type { MonsterJoin } from "./bestiary-rule.ts";
import type { Game } from "./game.ts";
import { createTemplateLootReader } from "./loot-placements.ts";
import { namesText } from "./template-scan.ts";

const TEMPLATE_SUFFIX = ".w2ent";
// Every creature template carries its abilities in this parameter; others are skipped unparsed.
const STATS_PARAM = "CCharacterStatsParam";

export interface MonsterTemplateScan {
  // Each template that joins an entry, by depot path.
  readonly joins: ReadonlyMap<string, MonsterJoin>;
  // The loot tables each entry's templates name, by entry GUID.
  readonly drops: ReadonlyMap<string, ReadonlySet<string>>;
  // The entries whose templates name each table.
  readonly droppers: ReadonlyMap<string, ReadonlySet<string>>;
  readonly read: number;
}

const add = (into: Map<string, Set<string>>, key: string, value: string) => {
  const set = into.get(key) ?? new Set<string>();
  set.add(value);
  into.set(key, set);
};

export function scanMonsterTemplates(
  game: Game,
  join: (template: string) => MonsterJoin | undefined,
): MonsterTemplateScan {
  const loot = createTemplateLootReader(game);
  const joins = new Map<string, MonsterJoin>();
  const drops = new Map<string, Set<string>>();
  const droppers = new Map<string, Set<string>>();
  let read = 0;
  const paths = game
    .list(TEMPLATE_SUFFIX)
    .map(({ entry }) => entry.path)
    .toSorted(Order.String);
  for (const path of paths) {
    if (!namesText(game.read(path)).includes(STATS_PARAM)) continue;
    read++;
    const joined = join(path);
    if (joined === undefined) continue;
    joins.set(path, joined);
    for (const param of loot(path)?.params ?? []) {
      for (const { table } of param.tables) {
        if (table === "") continue;
        add(drops, joined.entry, table);
        add(droppers, table, joined.entry);
      }
    }
  }
  return { joins, drops, droppers, read };
}
