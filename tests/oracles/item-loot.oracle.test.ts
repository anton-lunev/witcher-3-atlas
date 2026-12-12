/*
This oracle owns the item view's reverse loot lookup, checked on what `lootWays(loot, name,
catalog)` returns for a fixture loot file, and its agreement with a container card's contents,
`contentsOf`. It owns `src/items/loot-ways.ts` and the draw rule `canGive` of
`src/data/loot-contents.ts`.

  lootWays(loot, "1").creatures   // → one line per creature name whose tables can give the item
  lootWays(loot, "1")              // → nothing from a draw of 0–0, chance 0, a 0-roll pool or a level window that is empty
  contentsOf(container, tables)    // → lists exactly the draws lootWays counts
  lootWays(loot, "1").creatures[0] // → each distinct odds as stated, sorted; the widest drops per kill
  lootWays(loot, "1").monsters     // → the bestiary entries of the creature tables that can give it

Why does `?item=1057411` read "Dropped by Pirate · may drop" when the Pirate's table gives 0–0 of
it? The item view reads every table that names the item, while the card leaves out a draw that can
never give anything. The two readers of one table disagree unless they share the rule.

Three parts make the behaviour necessary. The draw: one table's entry, which can give the item
only if its quantity reaches 1, its stated chance and its table's chance are above 0, a pool's
table rolls at least once and the entry's level window meets the table's. The line: every table
of one creature name merged, its odds each as the game states them. The card: a container's
template draws its tables, and lists their possible draws.

The laws. For every loot file: the item view lists no giver, line, quest or flag that only an
impossible draw backs (decision by the owner, 2026-12-12, D12: "never lists a draw that can't
happen ... the same rule the map card already uses"). The card lists a container table's draw
exactly when the item view would count it. Each creature name is one line (docs/ui.md 6.22, Loot,
"one line per name"). A line's odds are the distinct stated odds, Guaranteed, then Stated by value,
Pool and Unstated, with "may drop" for a conditional guarantee or two definitions, and the widest drops per
kill, none for a carried inventory. Monsters are the bestiary entries of the creature tables that
can give it, with those tables.

How the oracle knows. The model reads the history's tables only and applies the draw rule as the
ruling words it. The driver decodes the loot file, calls `lootWays` and `contentsOf`, and records
the lines, odds, monsters and flags. Histories hold up to five tables of every giver kind over two
definitions of the item and one other item, with 0-quantity, 0-chance, 0-roll and disjoint-level
draws; constructed histories enter the Pirate's 0–0 draw and a table of two definitions.

Limits. The card side covers a container whose one template draws every container table in full
(alwaysPresent, no pick), plus a zero-chance reference. Partial picks are the card's own concern. Monster cards (`dropsOf`)
are not compared.
*/
import { oracleProperty, differs, pass } from "@tanstack/oracles";
import { Schema } from "effect";
import fc from "fast-check";
import type { ContainerDetails } from "../../src/data/catalog.ts";
import { contentsOf } from "../../src/data/loot-contents.ts";
import { LootFile, type StringId } from "../../src/data/schema.ts";
import { creatureCount, lootWays } from "../../src/items/loot-ways.ts";

const AUTHORITY =
  "docs/ui.md 6.8 and 6.22, Loot; decision by the owner (GitHub anton-lunev), 2026-12-12";
const NAME = "1" as StringId;
// Two definitions of the item and one other item.
const ITEMS = ["a1", "a2", "b"] as const;
const BESTIARY = [
  "BE570000-00000000-00000000-00000001",
  "BE570000-00000000-00000000-00000002",
] as const;
const STATED = [0, 5, 25.5] as const;
// undefined: no table chance; -1: the game's unset chance, read as none (real data has 281 such tables).
const TABLE_CHANCES = [undefined, 0, 25, 100, -1] as const;
const tableChance = (t: { readonly chance: number }): number => {
  const chance = TABLE_CHANCES[t.chance];
  return chance === undefined || chance < 0 ? 100 : chance;
};
const GIVERS = [
  "creature A",
  "creature B",
  "many",
  "quest",
  "quest unnamed",
  "placed",
  "placed unnamed",
  "shop",
  "container",
  "herb",
] as const;

interface EntryH {
  readonly item: number;
  readonly low: number;
  readonly high: number;
  // 0 Guaranteed, 1 Stated, 2 Pool, 3 Unstated.
  readonly odds: number;
  readonly stated: number;
  readonly minLevel: number;
  readonly maxLevel: number;
}
interface TableH {
  readonly giver: number;
  readonly named: boolean;
  readonly rolls: number;
  readonly fixed: boolean;
  readonly chance: number;
  readonly minLevel: number;
  readonly maxLevel: number;
  readonly bestiary: number;
  readonly entries: ReadonlyArray<EntryH>;
}
type History = ReadonlyArray<TableH>;

const entryArb = fc.record({
  item: fc.integer({ min: 0, max: 2 }),
  low: fc.integer({ min: 0, max: 2 }),
  high: fc.integer({ min: 0, max: 2 }),
  odds: fc.integer({ min: 0, max: 3 }),
  stated: fc.integer({ min: 0, max: STATED.length - 1 }),
  minLevel: fc.integer({ min: 0, max: 3 }),
  maxLevel: fc.integer({ min: 0, max: 3 }),
});
const historyArb: fc.Arbitrary<History> = fc.array(
  fc.record({
    giver: fc.integer({ min: 0, max: GIVERS.length - 1 }),
    named: fc.boolean(),
    rolls: fc.integer({ min: 0, max: 3 }),
    fixed: fc.boolean(),
    chance: fc.integer({ min: 0, max: TABLE_CHANCES.length - 1 }),
    minLevel: fc.integer({ min: 0, max: 3 }),
    maxLevel: fc.integer({ min: 0, max: 3 }),
    bestiary: fc.integer({ min: 0, max: 3 }),
    entries: fc.array(entryArb, { maxLength: 3 }),
  }),
  { maxLength: 5 },
);

const E = (over: Partial<EntryH> = {}): EntryH => ({
  item: 0,
  low: 1,
  high: 1,
  odds: 0,
  stated: 1,
  minLevel: 0,
  maxLevel: 0,
  ...over,
});
const T = (over: Partial<TableH> = {}): TableH => ({
  giver: 0,
  named: false,
  rolls: 1,
  fixed: false,
  chance: 0,
  minLevel: 0,
  maxLevel: 0,
  bestiary: 0,
  entries: [E()],
  ...over,
});

// ---- The fixture.

const ODDS = (e: EntryH) =>
  [
    { _tag: "Guaranteed" },
    { _tag: "Stated", value: STATED[e.stated] },
    { _tag: "Pool" },
    { _tag: "Unstated" },
  ][e.odds];

function giverOf(t: TableH) {
  const kind = GIVERS[t.giver];
  const bestiary =
    t.bestiary === 0
      ? {}
      : { bestiary: t.bestiary === 3 ? [...BESTIARY] : [BESTIARY[t.bestiary - 1]] };
  switch (kind) {
    case "creature A":
      return {
        _tag: "Creature",
        name: "Wolf",
        ...(t.named ? { nameStringId: "50" } : {}),
        ...bestiary,
      };
    case "creature B":
      return { _tag: "Creature", name: "Pirate", ...bestiary };
    case "many":
      return { _tag: "ManyCreatures" };
    case "quest":
    case "placed":
      return { _tag: "Quest", quest: t.named ? "q2" : "q1" };
    case "quest unnamed":
    case "placed unnamed":
      return { _tag: "Quest" };
    case "shop":
      return { _tag: "Shop" };
    case "container":
      return { _tag: "Container" };
    default:
      return { _tag: "Herb" };
  }
}

const isCreature = (t: TableH) => t.giver <= 1;
const tableId = (index: number) => `t${index}`;

function lootOf(history: History): LootFile {
  return Schema.decodeUnknownSync(LootFile)({
    files: [{ bundle: "b", depotPath: "fixture.xml", contentHash: "0000000000000000" }],
    items: ITEMS.map((id, at) => ({
      id,
      nameStringId: at < 2 ? NAME : "2",
      category: "junk",
      quest: false,
    })),
    tables: history.map((t, index) => ({
      id: tableId(index),
      rolls: { min: Math.min(1, t.rolls), max: t.rolls },
      ...(t.minLevel === 0 ? {} : { minLevel: t.minLevel }),
      ...(t.maxLevel === 0 ? {} : { maxLevel: t.maxLevel }),
      ...(TABLE_CHANCES[t.chance] === undefined ? {} : { chance: TABLE_CHANCES[t.chance] }),
      source: 0,
      giver: giverOf(t),
      ...(isCreature(t) && t.fixed ? { fixed: true } : {}),
      ...(GIVERS[t.giver]?.startsWith("placed") === true ? { placed: true } : {}),
      entries: t.entries.map((e) => ({
        item: ITEMS[e.item],
        quantity: { min: Math.min(e.low, e.high), max: e.high },
        ...(e.minLevel === 0 ? {} : { minLevel: e.minLevel }),
        ...(e.maxLevel === 0 ? {} : { maxLevel: e.maxLevel }),
        odds: ODDS(e),
      })),
    })),
    quests: [],
  });
}

// ---- The model: the draw rule as the ruling words it, and the item view's lines.

// All generated bounds are 1–3. A common level is a witness, including a shared endpoint.
function possible(t: TableH, e: EntryH): boolean {
  const admits = (range: TableH | EntryH, level: number) =>
    level >= range.minLevel && (range.maxLevel === 0 || level <= range.maxLevel);
  const rolls = e.odds !== 2 || t.rolls > 0 || (isCreature(t) && t.fixed);
  return (
    rolls &&
    e.high > 0 &&
    tableChance(t) > 0 &&
    (e.odds !== 1 || (STATED[e.stated] ?? 0) > 0) &&
    [1, 2, 3].some((level) => admits(t, level) && admits(e, level))
  );
}

const held = (t: TableH) => t.entries.filter((e) => e.item < 2 && possible(t, e));
const RANK = [0, 1, 2, 3];
const oddsKey = (e: EntryH | undefined): readonly [number, number] =>
  e === undefined ? [3, 0] : [RANK[e.odds] ?? 3, e.odds === 1 ? (STATED[e.stated] ?? 0) : 0];

interface Line {
  readonly key: string;
  readonly odds: ReadonlyArray<readonly [number, number]>;
  readonly rolls: readonly [number, number] | undefined;
}

function lines(history: History): ReadonlyArray<Line> {
  const byKey = new Map<string, Line>();
  for (const t of history) {
    const h = held(t);
    if (!isCreature(t) || h.length === 0) continue;
    const key = t.giver === 0 ? (t.named ? "50" : "Wolf") : "Pirate";
    const entry = h.length === 1 ? h[0] : undefined;
    const certain = tableChance(t) >= 100 && entry?.low !== 0;
    const odds = oddsKey(entry?.odds === 0 && !certain ? undefined : entry);
    const rolls = t.fixed ? undefined : ([Math.min(1, t.rolls), t.rolls] as const);
    const known = byKey.get(key);
    if (known === undefined) byKey.set(key, { key, odds: [odds], rolls });
    else {
      const all = [...known.odds, odds].filter(
        (o, at, list) => list.findIndex((x) => x[0] === o[0] && x[1] === o[1]) === at,
      );
      byKey.set(key, {
        key,
        odds: all.toSorted((a, b) => a[0] - b[0] || a[1] - b[1]),
        rolls:
          known.rolls === undefined || rolls === undefined
            ? undefined
            : [Math.min(known.rolls[0], rolls[0]), Math.max(known.rolls[1], rolls[1])],
      });
    }
  }
  return [...byKey.values()];
}

function givers(history: History) {
  const can = history.filter((t) => held(t).length > 0);
  const kinds = (...names: ReadonlyArray<string>) =>
    can.filter((t) => names.includes(GIVERS[t.giver] ?? ""));
  const quests = (name: string) => [...new Set(kinds(name).map((t) => (t.named ? "q2" : "q1")))];
  return {
    creatures: lines(history).map((line) => line.key),
    many: kinds("many").length > 0,
    quests: quests("quest"),
    questLoot: kinds("quest unnamed").length > 0,
    placed: quests("placed"),
    placedUnknown: kinds("placed unnamed").length > 0,
    shop: kinds("shop").length > 0,
    containers: kinds("container").length > 0,
    herb: kinds("herb").length > 0,
  };
}

function monsters(history: History) {
  const byEntry = new Map<string, Array<string>>();
  history.forEach((t, index) => {
    if (!isCreature(t) || held(t).length === 0 || t.bestiary === 0) return;
    for (const entry of t.bestiary === 3 ? BESTIARY : [BESTIARY[t.bestiary - 1] ?? ""])
      byEntry.set(entry, [...(byEntry.get(entry) ?? []), tableId(index)]);
  });
  return [...byEntry].map(([entry, tables]) => ({ entry, tables }));
}

// ---- The driver's readers.

function observedGivers(history: History) {
  const w = lootWays(lootOf(history), NAME);
  return {
    creatures: w.creatures.map((c) => c.nameStringId ?? c.name),
    many: w.manyCreatures,
    quests: w.quests.map((q) => q.id),
    questLoot: w.questLoot,
    placed: w.placed.map((q) => q.id),
    placedUnknown: w.placedUnknown,
    shop: w.shop,
    containers: w.containers,
    herb: w.herb,
  };
}

const ODDS_RANK = { Guaranteed: 0, Stated: 1, Pool: 2, Unstated: 3 } as const;

function observedLines(history: History) {
  return lootWays(lootOf(history), NAME).creatures.map((c) => ({
    key: c.nameStringId ?? c.name,
    odds: c.odds.map((o) => [ODDS_RANK[o._tag], o._tag === "Stated" ? o.value : 0] as const),
    rolls: c.rolls === undefined ? undefined : ([c.rolls.min, c.rolls.max] as const),
  }));
}

// The second reference cannot add a draw, even when the same table also has a live reference.
function cardDraws(history: History): ReadonlyArray<string> {
  const loot = lootOf(history);
  const tables = new Map(loot.tables.map((table) => [table.id, table]));
  const refs = history.flatMap((t, index) =>
    GIVERS[t.giver] === "container"
      ? [{ table: tableId(index) }, { table: tableId(index), chance: 0 }]
      : [],
  );
  const details = {
    container: { template: 0 },
    file: { templates: [{ path: "t", params: [{ tables: refs, alwaysPresent: true }] }] },
  } as unknown as ContainerDetails;
  const { guaranteed, possible: maybe, pools } = contentsOf(details, tables);
  return [...guaranteed, ...maybe, ...pools.flatMap((pool) => pool.entries)]
    .map((e) => `${e.item} ${e.quantity.max}`)
    .toSorted();
}

const modelCard = (history: History) =>
  history
    .flatMap((t) =>
      GIVERS[t.giver] === "container"
        ? t.entries.filter((e) => possible(t, e)).map((e) => `${ITEMS[e.item]} ${e.high}`)
        : [],
    )
    .toSorted();

const PIRATE: History = [
  T({ giver: 1, rolls: 3, entries: [E({ low: 0, high: 0, odds: 3 })] }),
  T({ giver: 7 }),
];
const impossible = (history: History) =>
  history.some((t) => t.entries.some((e) => e.item < 2 && !possible(t, e)));

oracleProperty({
  id: "loot-no-impossible-draw",
  owns: ["src/items/loot-ways.ts#lootWays", "src/data/loot-contents.ts#canGive"],
  law: {
    statement:
      "For every loot file, the item view lists a creature, quest or way only when one of its tables can give the item: a quantity that reaches 1, a chance and a table chance above 0, a pool whose table rolls at least once, and a level window that meets the table's.",
    authority: AUTHORITY,
    limits: "Two definitions of the item; tables of every giver kind.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 100,
    fixedSeeds: [611],
    states: ["impossible draw"],
    constructed: [
      { name: "the pirate's 0-0 gauntlets", enters: ["impossible draw"], build: () => PIRATE },
    ],
  },
  reached: (h) => (impossible(h) ? ["impossible draw"] : []),
  model: givers,
  driver: (h, observe) => observe("givers", observedGivers(h)),
  check: (_, trace, expected) =>
    differs(
      "givers",
      "loot-no-impossible-draw",
      trace.find((o) => o.checkpoint === "givers")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "the pirate listed",
      law: "loot-no-impossible-draw",
      history: { constructed: "the pirate's 0-0 gauntlets" },
      corrupt: (trace) =>
        trace.map((o) => ({ ...o, value: { ...(o.value as object), creatures: ["Pirate"] } })),
    },
  ],
});

oracleProperty({
  id: "loot-card-agrees",
  owns: ["src/data/loot-contents.ts#contentsOf", "src/data/loot-contents.ts#canGive"],
  law: {
    statement:
      "For every container table a template draws in full, the card lists a draw exactly when the item view's rule says it can give its item.",
    authority: AUTHORITY + " (one rule, shared)",
    limits: "Templates that use every table; the card's level window comes from the table.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 100,
    fixedSeeds: [612],
    states: ["impossible container draw"],
    constructed: [
      {
        name: "blocked table and touching windows",
        enters: ["impossible container draw"],
        build: () => [
          T({ giver: 8, chance: 1 }),
          T({ giver: 8, maxLevel: 2, entries: [E({ minLevel: 2, low: 0 }), E({ minLevel: 3 })] }),
        ],
      },
      {
        name: "chance 0 in a chest",
        enters: ["impossible container draw"],
        build: () => [T({ giver: 8, entries: [E({ odds: 1, stated: 0 }), E({ item: 2 })] })],
      },
    ],
  },
  reached: (h) =>
    h.some((t) => GIVERS[t.giver] === "container" && t.entries.some((e) => !possible(t, e)))
      ? ["impossible container draw"]
      : [],
  model: modelCard,
  driver: (h, observe) => observe("card", cardDraws(h)),
  check: (_, trace, expected) =>
    differs(
      "card",
      "loot-card-agrees",
      trace.find((o) => o.checkpoint === "card")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a chance-0 draw on the card",
      law: "loot-card-agrees",
      history: { constructed: "chance 0 in a chest" },
      corrupt: () => [{ checkpoint: "card", value: ["a1 1", "b 1"] }],
    },
  ],
});

oracleProperty({
  id: "loot-one-line-per-name",
  owns: ["src/items/loot-ways.ts#lootWays", "src/items/loot-ways.ts#creatureCount"],
  law: {
    statement:
      "For every loot file, the item view has one line per creature name that can give the item, in the order its first table comes, and its count of creatures is the number of lines.",
    authority:
      "docs/ui.md 6.22, Loot ('one line per name'; 'The row's \"Dropped by\" count is the number of these lines')",
    limits: "Two creature names, one with and one without a name string.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 100,
    fixedSeeds: [613],
    states: ["two tables of one name"],
    constructed: [
      {
        name: "two wolf tables",
        enters: ["two tables of one name"],
        build: () => [T(), T({ entries: [E({ item: 1, odds: 1 })] }), T({ giver: 1 })],
      },
    ],
  },
  reached: (h) => {
    const keys = h
      .filter((t) => isCreature(t) && held(t).length > 0)
      .map((t) => `${t.giver} ${t.giver === 0 && t.named}`);
    return new Set(keys).size < keys.length ? ["two tables of one name"] : [];
  },
  model: (h) => ({ lines: lines(h).map((line) => line.key), count: lines(h).length }),
  driver: (h, observe) => {
    const w = lootWays(lootOf(h), NAME);
    observe("lines", {
      lines: w.creatures.map((c) => c.nameStringId ?? c.name),
      count: creatureCount(w),
    });
  },
  check: (_, trace, expected) =>
    differs(
      "lines",
      "loot-one-line-per-name",
      trace.find((o) => o.checkpoint === "lines")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a name twice",
      law: "loot-one-line-per-name",
      history: { constructed: "two wolf tables" },
      corrupt: () => [
        { checkpoint: "lines", value: { lines: ["Wolf", "Wolf", "Pirate"], count: 3 } },
      ],
    },
  ],
});

oracleProperty({
  id: "loot-odds",
  owns: ["src/items/loot-ways.ts#lootWays"],
  law: {
    statement:
      "For every creature line, its odds are the distinct odds of its tables' draws as the game states them, Guaranteed, then Stated by value, Pool and Unstated, a table with two definitions or a guarantee subject to table chance or zero quantity reading Unstated; its drops per kill are the widest of its tables', none when a carried inventory is among them.",
    authority: "docs/ui.md 6.22, Loot",
    limits: "Stated values 5 and 25.5 (0 is impossible).",
  },
  histories: {
    arbitrary: historyArb,
    runs: 100,
    fixedSeeds: [614],
    states: ["merged odds", "two definitions in one table", "conditional guarantee"],
    constructed: [
      {
        name: "guaranteed only when the table fires",
        enters: ["conditional guarantee"],
        build: () => [T({ chance: 2 }), T({ giver: 1, chance: 3 })],
      },
      {
        name: "zero or more",
        enters: ["conditional guarantee"],
        build: () => [T({ entries: [E({ low: 0, high: 2 })] })],
      },
      {
        name: "werewolf 25 or 35",
        enters: ["merged odds"],
        build: () => [
          T({ rolls: 2, entries: [E({ odds: 1, stated: 2 })] }),
          T({ rolls: 1, entries: [E({ odds: 1, stated: 1 })] }),
        ],
      },
      {
        name: "two definitions",
        enters: ["two definitions in one table"],
        build: () => [T({ entries: [E(), E({ item: 1 })] })],
      },
    ],
  },
  reached: (h) => [
    ...(h.some(
      (t) =>
        isCreature(t) &&
        held(t).length === 1 &&
        held(t).some((e) => e.odds === 0 && (e.low === 0 || t.chance === 2)),
    )
      ? ["conditional guarantee"]
      : []),
    ...(lines(h).some((line) => line.odds.length > 1) ? ["merged odds"] : []),
    ...(h.some((t) => isCreature(t) && held(t).length > 1) ? ["two definitions in one table"] : []),
  ],
  model: (h) => lines(h).map((line) => ({ key: line.key, odds: line.odds, rolls: line.rolls })),
  driver: (h, observe) => observe("odds", observedLines(h)),
  check: (_, trace, expected) =>
    differs("odds", "loot-odds", trace.find((o) => o.checkpoint === "odds")?.value, expected) ??
    pass,
  calibrations: [
    {
      name: "odds out of order",
      law: "loot-odds",
      history: { constructed: "werewolf 25 or 35" },
      corrupt: () => [
        {
          checkpoint: "odds",
          value: [
            {
              key: "Wolf",
              odds: [
                [1, 25.5],
                [1, 5],
              ],
              rolls: [1, 2],
            },
          ],
        },
      ],
    },
  ],
});

oracleProperty({
  id: "loot-monsters",
  owns: ["src/items/loot-ways.ts#lootWays"],
  law: {
    statement:
      "For every loot file, the item view's monsters are the bestiary entries named by the creature tables that can give the item, each with those tables in the file's order.",
    authority: "docs/ui.md 6.22, Loot ('Monsters that drop it')",
    limits: "Two bestiary entries.",
  },
  histories: {
    arbitrary: historyArb,
    runs: 100,
    fixedSeeds: [615],
    states: ["entry of two tables"],
    constructed: [
      {
        name: "wolf in two tables",
        enters: ["entry of two tables"],
        build: () => [T({ bestiary: 1 }), T({ giver: 1, bestiary: 3 })],
      },
    ],
  },
  reached: (h) => (monsters(h).some((m) => m.tables.length > 1) ? ["entry of two tables"] : []),
  model: monsters,
  driver: (h, observe) =>
    observe(
      "monsters",
      lootWays(lootOf(h), NAME).monsters.map((m) => ({ entry: m.entry, tables: [...m.tables] })),
    ),
  check: (_, trace, expected) =>
    differs(
      "monsters",
      "loot-monsters",
      trace.find((o) => o.checkpoint === "monsters")?.value,
      expected,
    ) ?? pass,
  calibrations: [
    {
      name: "a table lost",
      law: "loot-monsters",
      history: { constructed: "wolf in two tables" },
      corrupt: () => [{ checkpoint: "monsters", value: [{ entry: BESTIARY[0], tables: ["t0"] }] }],
    },
  ],
});
