// One pass over the game's templates for the bestiary (docs/data-sources.md, Bestiary): each NPC
// template's entry by the kill rule, and the loot tables that entry's templates drop.
import { Order } from "effect";
import type { MonsterJoin } from "./bestiary-rule.ts";
import { certainTables } from "./containers.ts";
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
  // The tables of `drops` that some template of the entry does not always drop: none, or by chance.
  readonly uncertain: ReadonlyMap<string, ReadonlySet<string>>;
  // The entries whose templates name each table.
  readonly droppers: ReadonlyMap<string, ReadonlySet<string>>;
  // Each joined template's tables and those it always drops, for a spawn's own drops.
  readonly loot: ReadonlyMap<string, TemplateDrops>;
  readonly read: number;
}

export interface TemplateDrops {
  readonly tables: ReadonlySet<string>;
  readonly certain: ReadonlySet<string>;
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
  const templates = new Map<string, number>();
  const certain = new Map<string, Map<string, number>>();
  const own = new Map<string, TemplateDrops>();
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
    templates.set(joined.entry, (templates.get(joined.entry) ?? 0) + 1);
    // A spawned monster drops its own loot, not that of the template it replaces.
    const template = loot(joined.body);
    const counts = certain.get(joined.entry) ?? new Map<string, number>();
    for (const table of new Set(
      template === undefined ? [] : certainTables(template, template.pick),
    ))
      counts.set(table, (counts.get(table) ?? 0) + 1);
    certain.set(joined.entry, counts);
    own.set(path, {
      tables: new Set(
        (template?.params ?? []).flatMap((param) =>
          param.tables.flatMap(({ table }) => (table === "" ? [] : [table])),
        ),
      ),
      certain: new Set(template === undefined ? [] : certainTables(template, template.pick)),
    });
    for (const param of template?.params ?? []) {
      for (const { table } of param.tables) {
        if (table === "") continue;
        add(drops, joined.entry, table);
        add(droppers, table, joined.entry);
      }
    }
  }
  const uncertain = new Map(
    [...drops].map(([entry, tables]) => {
      const counts = certain.get(entry);
      const all = templates.get(entry);
      return [entry, new Set([...tables].filter((table) => counts?.get(table) !== all))] as const;
    }),
  );
  return { joins, drops, uncertain, droppers, loot: own, read };
}
