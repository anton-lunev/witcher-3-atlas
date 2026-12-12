// Oracle: joining a save against the atlas, and the completion figures it feeds (save-sync plan,
// docs/superpowers/plans/2026-12-10-save-sync.md, sections 4 and 8; docs/ui.md 6.18, 6.21, 6.24).
//
// Laws, against a model that reads the save the way section 4's table states it:
// - L1 entries: each key gets the highest-ranked state any evidence gives it (known < discovered <
//   active < completed < failed).
// - L2 entries ⊆ evidence: no entry for a key of an untracked kind.
// - L3 shared tags: a tag several pins share gives every one of them its state.
// - L4 unmatched: each journal entry, pin tag and opened tag the atlas lacks counts once.
// - L6 herbs: a herb counts only in a region atlas.json flags `herbTags`.
// - D1 untagged: a container the data gives no save tag is listed as untracked, and with a save
//   shown its manual mark shows and counts (owner, 2026-12-12).
// - L7 tallies: each group's found count is the number of its keys that show found.
// - D5 things: each key counts once in a group, though two pins stand for it (owner, 2026-12-12).
// - L8 badges = completion: legend rows and Hide found count both pins of a marked container.
// - L9 no throw on any journal shape; L5 cost: a deep journal chain joins in linear time
//   (fixed by 71966b8f; this guards it with a cheap bound).
//
// Limits: one region with a fixed set of pins, containers, herbs, quests and one Gwent card, each
// standing for its kind; the save varies. Merchants, the start page's totals file and the worker
// copy of the join are not judged here.
import { runInNewContext } from "node:vm";
import { vi } from "vitest";
import { differs, oracleProperty, pass } from "@tanstack/oracles";
import fc from "fast-check";
import { Schema } from "effect";
import { completionKeys, tallyGroups } from "../../src/data/completion.ts";
import {
  type AtlasEntry,
  type ContainersFile,
  GwentCardId,
  HerbsFile,
  type QuestIndex,
  SaveSnapshot,
} from "../../src/data/schema.ts";
import { containerDetails } from "../../src/data/catalog.ts";
import { categoryOf } from "../../src/map/categories.ts";
import { countFeatures } from "../../src/map/filters.ts";
import { buildJoinIndex } from "../../src/saves/join-index.ts";
import {
  journalChains,
  joinSnapshot,
  saveEvidence,
  showProgress,
  type SaveState,
} from "../../src/saves/progress.ts";
import { EMPTY_PROGRESS, found, setFound } from "../../src/state/progress-model.ts";
import { feature } from "../builders.ts";

const AUTHORITY =
  "save-sync plan sections 4 and 8; docs/ui.md 6.18, 6.21 and 6.24; owner rulings D1 and D5, 2026-12-12";
const REGION = "fixture-land";

// ---------------------------------------------------------------- the fixed atlas
// Pins: two share the tag "crossing" (L3); two nest pins stand for one container (D5).
const SIGN = feature("crossing", "RoadSign");
const HARBOR = feature("crossing", "Harbor");
const CAMP = feature("camp", "BanditCamp");
const NEST_A = feature("nestA", "MonsterNest");
const NEST_B = feature("nestB", "MonsterNest");
const FEATURES = [SIGN, HARBOR, CAMP, NEST_A, NEST_B];
const NEST = `${REGION}/W3Container/nest`;
// Three notable chests; the history decides which carry a save tag.
const CHESTS = ["c1", "c2", "c3"] as const;
const chestId = (c: string) => `${REGION}/W3Container/${c}`;
const chestTag = (c: string) => `TAG-${c}`;

// The model's own key of each pin: a nest pin is marked under its container (6.18).
const PIN_KEY: ReadonlyMap<string, string> = new Map([
  [SIGN.id, `feature:${SIGN.id}`],
  [HARBOR.id, `feature:${HARBOR.id}`],
  [CAMP.id, `feature:${CAMP.id}`],
  [NEST_A.id, `container:${NEST}`],
  [NEST_B.id, `container:${NEST}`],
]);
// Section 4: activity pins take known, discovered and completed; discovery pins only discovered.
const ACTIVITY = new Set(["BanditCamp", "MonsterNest"]);
const HERBS = [
  { tag: "H1", key: `feature:${REGION}/W3Herb/herb_a/1/3/0` },
  { tag: "H2", key: `feature:${REGION}/W3Herb/herb_a/2/4/0` },
];
const QUESTS = { Q1: "main", Q2: "secondary" } as const;
const OBJECTIVE = "Q1/O1";
const CARD = { index: 7, id: "gwent_card_7" };

const STRONGEST_FIRST: SaveState[] = ["failed", "completed", "active", "discovered", "known"];
const STATUS = {
  inactive: undefined,
  active: "active",
  success: "completed",
  failed: "failed",
} as const;
type Status = keyof typeof STATUS;

// The journal's template: G holds the known quests Q1, Q2 and the unknown QX; G2 holds only the
// unknown QY. P1 is Q1's phase, O1 its known objective and O9 an objective the atlas lacks.
const JOURNAL = [
  { guid: "G" },
  { guid: "Q1", parent: "G" },
  { guid: "Q2", parent: "G" },
  { guid: "QX", parent: "G" },
  { guid: "P1", parent: "Q1" },
  { guid: "O1", parent: "P1" },
  { guid: "O9", parent: "P1" },
  { guid: "G2" },
  { guid: "QY", parent: "G2" },
] as const;

interface World {
  readonly nestTag: boolean;
  readonly herbTags: boolean;
  readonly tagged: Readonly<Record<(typeof CHESTS)[number], boolean>>;
}
interface Save {
  readonly journal: ReadonlyArray<{ readonly at: number; readonly status: Status }>;
  readonly known: ReadonlyArray<string>;
  readonly discovered: ReadonlyArray<string>;
  readonly disabled: ReadonlyArray<string>;
  readonly opened: ReadonlyArray<string>;
  readonly gwent: ReadonlyArray<readonly [number, number]>;
}
interface History {
  readonly world: World;
  readonly save: Save;
  readonly marks: ReadonlyArray<string>;
}

const PIN_TAGS = ["crossing", "camp", "nestA", "nestB", "nowhere"];
const OPENED_TAGS = [...CHESTS.map(chestTag), "NEST", "H1", "H2", "stray"];
const ALL_KEYS = [
  ...new Set([
    ...PIN_KEY.values(),
    ...CHESTS.map((c) => `container:${chestId(c)}`),
    ...HERBS.map((h) => h.key),
    "quest:Q1",
    "quest:Q2",
    `objective:${OBJECTIVE}`,
    `gwent:${CARD.id}`,
  ]),
];
const history: fc.Arbitrary<History> = fc.record({
  world: fc.record({
    nestTag: fc.boolean(),
    herbTags: fc.boolean(),
    tagged: fc.record({ c1: fc.boolean(), c2: fc.boolean(), c3: fc.boolean() }),
  }),
  save: fc.record({
    // Indexes into JOURNAL, repeats allowed: a damaged save can name a GUID twice (L4).
    journal: fc.array(
      fc.record({
        at: fc.nat({ max: JOURNAL.length - 1 }),
        status: fc.constantFrom<Status>("inactive", "active", "success", "failed"),
      }),
      { maxLength: 14 },
    ),
    known: fc.subarray(PIN_TAGS),
    discovered: fc.subarray(PIN_TAGS),
    disabled: fc.subarray(PIN_TAGS),
    opened: fc.array(fc.constantFrom(...OPENED_TAGS), { maxLength: 8 }),
    gwent: fc.array(fc.tuple(fc.constantFrom(7, 9), fc.nat({ max: 2 })), { maxLength: 3 }),
  }),
  marks: fc.subarray(ALL_KEYS),
});

// ---------------------------------------------------------------- the production inputs
// Only the fields the join reads; the rest of atlas.json is not judged here.
const entryOf = (herbTags: boolean): Pick<AtlasEntry, "regions"> =>
  ({
    regions: [
      {
        id: REGION,
        manifest: "m.json",
        nameStringIds: [],
        worlds: ["levels/land/land.w2w"],
        ...(herbTags ? { herbTags: true } : {}),
      },
    ],
  }) as never;
const herbsFile = Schema.decodeSync(HerbsFile)({
  region: REGION,
  kinds: [{ item: "herb_a", tables: [], templates: [], count: 2 }],
  floors: [],
  points: { x: [1, 2], y: [3, 4], z: [0, 0] },
  inside: [],
  tags: ["H1", "H2"],
});
const questsFile: QuestIndex = {
  region: REGION,
  quests: Object.entries(QUESTS).map(([id, type]) => ({
    id,
    type,
    objectives: id === "Q1" ? [{ id: OBJECTIVE }] : [],
  })),
} as never;
// Only the fields the join and completion read; the rest of a container is not judged here.
const containersOf = (world: World): ContainersFile =>
  ({
    region: REGION,
    layers: [],
    templates: [],
    floors: [],
    containers: [
      {
        id: NEST,
        ...(world.nestTag ? { sourceTag: "NEST" } : {}),
        pins: [NEST_A.id, NEST_B.id],
        notable: ["x"],
      },
      ...CHESTS.map((c) => ({
        id: chestId(c),
        ...(world.tagged[c] ? { sourceTag: chestTag(c) } : {}),
        notable: ["x"],
      })),
    ],
  }) as never;
const snapshotOf = (save: Save) =>
  Schema.decodeSync(SaveSnapshot)({
    saveVersion: 68,
    playthrough: "0123456789abcdef",
    world: "levels/land/land.w2w",
    player: { x: 0, y: 0, z: 0, yaw: 0 },
    known: [...save.known],
    discovered: [...save.discovered],
    disabled: [...save.disabled],
    journal: save.journal.map(({ at, status }) => ({ ...JOURNAL[at]!, status })),
    opened: [...save.opened],
    gwent: save.gwent.map(([i, n]) => [i, n]),
  } as never);

// ---------------------------------------------------------------- the model
interface Joined {
  readonly entries: Readonly<Record<string, SaveState>>;
  readonly unmatched: { quests: number; objectives: number; pins: number; containers: number };
  readonly untracked: ReadonlyArray<string>;
  readonly shown: Readonly<Record<string, boolean>>;
  readonly tallies: Readonly<Record<string, { total: number; found: number }>>;
  readonly badges: Readonly<Record<string, { pins: number; found: number }>>;
  readonly visible: number;
}
function model(h: History): Joined {
  // Collect all testimony first so the answer is independent of arrival order.
  const evidence = new Map<string, Set<SaveState>>();
  const put = (key: string, state: SaveState | undefined) => {
    if (state !== undefined) evidence.set(key, (evidence.get(key) ?? new Set()).add(state));
  };
  // Journal: which template entries the save holds, by GUID.
  const present = new Map<string, Array<Status>>();
  for (const { at, status } of h.save.journal) {
    const guid = JOURNAL[at]!.guid;
    present.set(guid, [...(present.get(guid) ?? []), status]);
  }
  const has = (guid: string) => present.has(guid);
  // A group counts when it holds a known quest, whether or not the group's own entry is saved:
  // depth runs along parent links. An objective needs its quest and phase entries present.
  const questGroup = has("Q1") || has("Q2");
  const statesOf = (guid: string) => (present.get(guid) ?? []).map((s) => STATUS[s]);
  if (questGroup)
    for (const q of ["Q1", "Q2"]) if (has(q)) statesOf(q).forEach((s) => put(`quest:${q}`, s));
  const chain = questGroup && has("Q1") && has("P1");
  if (chain && has("O1")) statesOf("O1").forEach((s) => put(`objective:${OBJECTIVE}`, s));
  const unmatched = {
    quests: questGroup && has("QX") ? 1 : 0,
    objectives: chain && has("O1") && has("O9") ? 1 : 0,
    pins: 0,
    containers: 0,
  };
  // Pins.
  const tags = new Set([...h.save.known, ...h.save.discovered, ...h.save.disabled]);
  for (const tag of tags) {
    const pins = FEATURES.filter((f) => f.sourceTag === tag);
    if (pins.length === 0) unmatched.pins += 1;
    for (const pin of pins) {
      const key = PIN_KEY.get(pin.id)!;
      if (ACTIVITY.has(pin.pinType)) {
        put(
          key,
          h.save.disabled.includes(tag)
            ? "completed"
            : h.save.discovered.includes(tag)
              ? "discovered"
              : "known",
        );
      } else if (h.save.discovered.includes(tag)) put(key, "discovered");
    }
  }
  // Opened containers and herbs.
  for (const tag of new Set(h.save.opened)) {
    const chest = CHESTS.find((c) => h.world.tagged[c] && chestTag(c) === tag);
    const herb = h.world.herbTags ? HERBS.find((x) => x.tag === tag) : undefined;
    if (chest !== undefined) put(`container:${chestId(chest)}`, "completed");
    else if (tag === "NEST" && h.world.nestTag) put(`container:${NEST}`, "completed");
    else if (herb !== undefined) put(herb.key, "completed");
    else if (h.world.herbTags) unmatched.containers += 1;
  }
  if (h.save.gwent.some(([i, n]) => i === CARD.index && n > 0))
    put(`gwent:${CARD.id}`, "completed");

  const entries = Object.fromEntries(
    [...evidence].map(([key, states]) => [key, STRONGEST_FIRST.find((s) => states.has(s))!]),
  );
  // What shows (D1): the save decides a key it can record; herbs only where flagged.
  const untracked = CHESTS.filter((c) => !h.world.tagged[c]).map((c) => `container:${chestId(c)}`);
  const recorded = (key: string) =>
    !untracked.includes(key) && (!key.includes("/W3Herb/") || h.world.herbTags);
  const shown = Object.fromEntries(
    ALL_KEYS.map((k) => {
      const s = entries[k];
      return [
        k,
        recorded(k)
          ? s === "discovered" || s === "completed" || s === "failed"
          : h.marks.includes(k),
      ];
    }),
  );
  // Completion (D5): each group's distinct keys. Pins by legend category (trusted: categoryOf).
  const groups = new Map<string, Set<string>>();
  const add = (group: string, key: string) =>
    groups.set(group, (groups.get(group) ?? new Set()).add(key));
  for (const f of FEATURES) add(categoryOf(f.pinType), PIN_KEY.get(f.id)!);
  for (const [q, type] of Object.entries(QUESTS)) add(type, `quest:${q}`);
  for (const c of CHESTS) add("notable", `container:${chestId(c)}`);
  const tallies = Object.fromEntries(
    [...groups].map(([g, keys]) => [
      g,
      { total: keys.size, found: [...keys].filter((k) => shown[k]).length },
    ]),
  );
  // L8: the legend's badge counts pins; completion counts the distinct keys of those pins.
  const badges: Record<string, { pins: number; found: number }> = {};
  for (const f of FEATURES) {
    const row = (badges[f.pinType] ??= { pins: 0, found: 0 });
    row.pins += 1;
    if (shown[PIN_KEY.get(f.id)!]) row.found += 1;
  }
  return {
    visible: FEATURES.filter((f) => !shown[PIN_KEY.get(f.id)!]).length,
    entries: Object.fromEntries(Object.entries(entries).filter(([k]) => recorded(k))),
    unmatched,
    untracked,
    shown,
    tallies,
    badges,
  };
}

oracleProperty<History, Joined>({
  id: "save-join",
  law: {
    statement:
      "Joining a save gives each key the highest state its evidence names, only for tracked keys, through every pin sharing a tag, with each unmatched journal entry, tag and opened tag counted once and herbs only in a flagged region; containers without a save tag are listed untracked and show the manual mark; each completion group counts each key once and finds exactly the keys that show found; legend badges and Hide found count all pins of those same keys.",
    authority: AUTHORITY,
    limits:
      "One fixed region and journal template; the save's contents vary. categoryOf is a trusted base shared with production (the legend's own table). Merchants and the start page's totals file are not judged.",
  },
  owns: [
    "src/saves/progress.ts#joinSnapshot",
    "src/saves/progress.ts#journalChains",
    "src/saves/progress.ts#showProgress",
    "src/saves/join-index.ts#buildJoinIndex",
    "src/map/filters.ts#countFeatures",
    "src/data/completion.ts#completionKeys",
    "src/data/completion.ts#tallyGroups",
  ],
  histories: {
    arbitrary: history,
    runs: 300,
    fixedSeeds: [1, 99],
    states: ["untagged chest marked", "two nest pins", "duplicate journal entry"],
    measured: ["shared tag discovered", "herbs flagged"],
    constructed: [
      {
        // Finding 2: the Moonblade chest has no save tag; marked by hand, with a save shown.
        name: "an untagged chest marked by hand",
        enters: ["untagged chest marked"],
        build: (h) => ({
          ...h,
          world: { ...h.world, tagged: { ...h.world.tagged, c1: false } },
          marks: [...new Set([...h.marks, `container:${chestId("c1")}`])],
        }),
      },
      {
        name: "a nest with two pins counted",
        enters: ["two nest pins"],
        build: (h) => ({
          ...h,
          world: { ...h.world, nestTag: false },
          save: { ...h.save, disabled: ["nestA"] },
        }),
      },
      {
        name: "a quest entry repeated in the save",
        enters: ["duplicate journal entry"],
        build: (h) => ({
          ...h,
          save: {
            ...h.save,
            journal: [
              { at: 0, status: "active" },
              { at: 1, status: "active" },
              { at: 3, status: "active" },
              { at: 3, status: "success" },
              ...h.save.journal.slice(0, 10),
            ],
          },
        }),
      },
    ],
  },
  model: (h) => model(h),
  driver: (h, observe) => {
    const entry = entryOf(h.world.herbTags);
    const containers = containersOf(h.world);
    const index = buildJoinIndex({
      entry,
      completionKeys: undefined,
      gwent: {
        cards: [{ index: CARD.index, id: Schema.decodeSync(GwentCardId)(CARD.id) }],
      } as never,
      regions: [
        {
          id: entry.regions[0]!.id,
          quests: questsFile,
          containers,
          herbs: herbsFile,
          features: { region: entry.regions[0]!.id, features: FEATURES },
          featured: containers,
        },
      ],
    });
    const source = joinSnapshot(
      snapshotOf(h.save),
      { file: "a.sav", size: 1, modified: 1, kind: "quick" },
      index,
      "b",
      1,
    );
    const evidence = saveEvidence(entry);
    const manual = h.marks.reduce((p, k) => setFound(p, k, true), EMPTY_PROGRESS);
    const shown = showProgress(manual, source, { mode: "latest" }, evidence);
    const groups = completionKeys({
      features: FEATURES,
      featured: containers,
      quests: questsFile,
      merchants: undefined,
    });
    const tallies = tallyGroups(groups, shown);
    const details = containerDetails(containers);
    const counts = countFeatures(
      FEATURES,
      { hiddenCategories: [], hiddenExpansions: [], hideFound: true },
      (id) => {
        const chest = details.get(id)?.container;
        return found(shown, chest === undefined ? `feature:${id}` : `container:${chest.id}`);
      },
    );
    const badges = Object.fromEntries(
      [...counts.pinTypes].map(([type, pins]) => [
        type,
        { pins, found: counts.found?.pinTypes.get(type) ?? 0 },
      ]),
    );
    if (h.marks.includes(`container:${chestId("c1")}`) && !h.world.tagged.c1)
      observe("reach", "untagged chest marked");
    if (counts.pinTypes.get("MonsterNest") === 2 && h.save.disabled.includes("nestA"))
      observe("reach", "two nest pins");
    const guids = h.save.journal.map(({ at }) => JOURNAL[at]!.guid);
    if (new Set(guids).size < guids.length) observe("reach", "duplicate journal entry");
    if (h.save.discovered.includes("crossing")) observe("reach", "shared tag discovered");
    if (h.world.herbTags) observe("reach", "herbs flagged");
    observe("joined", {
      entries: source.entries,
      unmatched: source.unmatched,
      untracked: source.untracked ?? [],
      shown: Object.fromEntries(ALL_KEYS.map((k) => [k, found(shown, k)])),
      tallies: Object.fromEntries(
        tallies.map((t) => [t.group, { total: t.total, found: t.found }]),
      ),
      badges,
      visible: counts.visible,
      evidenced: Object.keys(source.entries).every(evidence),
      duplicates: groups.flatMap((g) => g.keys.filter((k, i) => g.keys.indexOf(k) !== i)),
    });
  },
  check: (_h, observations, expected) => {
    const o = observations.find((x) => x.checkpoint === "joined")?.value as Joined & {
      evidenced: boolean;
      duplicates: ReadonlyArray<string>;
    };
    return (
      differs("joined", "L2 entries ⊆ evidence", o.evidenced, true) ??
      differs("joined", "L1 entries", o.entries, expected.entries) ??
      differs("joined", "L4 unmatched", o.unmatched, expected.unmatched) ??
      differs("joined", "D1 untagged", o.untracked, expected.untracked) ??
      differs("joined", "D1 untagged", o.shown, expected.shown) ??
      differs("joined", "D5 things", o.duplicates, []) ??
      differs("joined", "L7 tallies", o.tallies, expected.tallies) ??
      differs("joined", "L8 badges = completion", o.badges, expected.badges) ??
      differs("joined", "L8 Hide found", o.visible, expected.visible) ??
      pass
    );
  },
  calibrations: [
    {
      name: "the save hides an untagged chest's mark",
      law: "D1 untagged",
      history: { constructed: "an untagged chest marked by hand" },
      corrupt: (trace) =>
        trace.map((x) =>
          x.checkpoint === "joined"
            ? { ...x, value: { ...(x.value as Joined), untracked: [] } }
            : x,
        ),
    },
    {
      name: "a badge counts a found nest only once",
      law: "L8 badges = completion",
      history: { constructed: "a nest with two pins counted" },
      corrupt: (trace) =>
        trace.map((x) => {
          if (x.checkpoint !== "joined") return x;
          const v = x.value as Joined;
          return {
            ...x,
            value: { ...v, badges: { ...v.badges, MonsterNest: { pins: 2, found: 1 } } },
          };
        }),
    },
    {
      name: "a nest counted twice",
      law: "D5 things",
      history: { constructed: "a nest with two pins counted" },
      corrupt: (trace) =>
        trace.map((x) =>
          x.checkpoint === "joined"
            ? { ...x, value: { ...(x.value as Joined), duplicates: [`container:${NEST}`] } }
            : x,
        ),
    },
    {
      name: "a repeated entry counted twice",
      law: "L4 unmatched",
      history: { constructed: "a quest entry repeated in the save" },
      corrupt: (trace) =>
        trace.map((x) => {
          if (x.checkpoint !== "joined") return x;
          const v = x.value as Joined;
          return {
            ...x,
            value: { ...v, unmatched: { ...v.unmatched, quests: v.unmatched.quests + 1 } },
          };
        }),
    },
  ],
});

// ---------------------------------------------------------------- L9 and L5: any journal
interface Junk {
  readonly journal: ReadonlyArray<{ readonly guid: string; readonly parent: string | null }>;
}
const guid = fc.constantFrom("Q1", "Q2", "G", "P1", "O1", "x", "");
const junk: fc.Arbitrary<Junk> = fc.record({
  journal: fc.array(fc.record({ guid, parent: fc.option(guid, { nil: null }) }), { maxLength: 30 }),
});
const smallIndex = buildJoinIndex({
  entry: entryOf(true),
  completionKeys: undefined,
  gwent: undefined,
  regions: [{ id: entryOf(true).regions[0]!.id, quests: questsFile }],
});
const junkSnapshot = (journal: Junk["journal"]) =>
  Schema.decodeSync(SaveSnapshot)({
    saveVersion: 68,
    playthrough: "p",
    world: "w",
    player: { x: 0, y: 0, z: 0, yaw: 0 },
    known: [],
    discovered: [],
    disabled: [],
    journal: journal.map(({ guid: g, parent }) => ({
      guid: g,
      ...(parent === null ? {} : { parent }),
      status: "active",
    })),
    opened: [],
    gwent: [],
  } as never);
oracleProperty<Junk, { threw: boolean; outside: ReadonlyArray<string> }>({
  id: "save-join-any-journal",
  law: {
    statement:
      "Joining a journal of any shape, cycles and self-parents included, never throws and gives entries only for quests and objectives the atlas holds.",
    authority: AUTHORITY,
    limits: "GUIDs come from a small pool so cycles and repeats are common; statuses are fixed.",
  },
  owns: ["src/saves/progress.ts#joinSnapshot", "src/saves/progress.ts#journalChains"],
  histories: {
    arbitrary: junk,
    runs: 500,
    fixedSeeds: [8],
    fixed: [
      {
        name: "a cycle through a quest",
        history: {
          journal: [
            { guid: "Q1", parent: "G" },
            { guid: "G", parent: "Q1" },
          ],
        },
      },
    ],
  },
  model: () => ({ threw: false, outside: [] }),
  driver: ({ journal }, observe) => {
    try {
      const source = joinSnapshot(
        junkSnapshot(journal),
        { file: "a", size: 1, modified: 1, kind: "other" },
        smallIndex,
        "b",
        1,
      );
      observe("joined", {
        threw: false,
        outside: Object.keys(source.entries).filter(
          (k) => !["quest:Q1", "quest:Q2", `objective:${OBJECTIVE}`].includes(k),
        ),
      });
    } catch {
      observe("joined", { threw: true, outside: [] });
    }
  },
  check: (_h, observations, expected) =>
    differs("joined", "L9 no throw", observations[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "a throw",
      law: "L9 no throw",
      history: { fixed: "a cycle through a quest" },
      corrupt: (trace) => trace.map((x) => ({ ...x, value: { threw: true, outside: [] } })),
    },
  ],
});

// L5: a fifth distinct ancestor rules out both possible matches. Count parent lookups and
// stop at the budget, before an unbounded walk could reach the full depth of every chain.
const chainOf = (depth: number): Junk["journal"] =>
  Array.from({ length: depth }, (_, i) => ({
    guid: `n${i}`,
    parent: i === 0 ? null : `n${i - 1}`,
  }));
oracleProperty<number, { bounded: boolean; paths: string[][] }>({
  id: "save-join-linear-cost",
  law: {
    statement:
      "A deep chain retains only the paths of length two and four with at most five parent lookups per entry.",
    authority: "REPORT.md D4 (2026-12-11): linear join cost; fixed by 71966b8f",
    limits:
      "Counts Map lookups during journalChains at two depths. The VM timeout only guards against a non-returning walk.",
  },
  owns: ["src/saves/progress.ts#journalChains"],
  histories: [4000, 20000],
  label: (depth) => `chain of ${depth}`,
  model: () => ({
    bounded: true,
    paths: [
      ["n0", "n1"],
      ["n0", "n1", "n2", "n3"],
    ],
  }),
  driver: (depth, observe) => {
    const { journal } = junkSnapshot(chainOf(depth));
    let remaining = 5 * depth;
    class CountedMap<K, V> extends Map<K, V> {
      override get(key: K) {
        if (--remaining < 0) throw new Error("Parent lookup budget exceeded");
        return super.get(key);
      }
    }
    let paths: string[][] = [];
    try {
      vi.stubGlobal("Map", CountedMap);
      const chains: ReturnType<typeof journalChains> = runInNewContext(
        "walk(journal)",
        { walk: journalChains, journal },
        { timeout: 2000 },
      );
      paths = [...chains.values()].map((path) => [...path]);
    } catch {
      remaining = -1;
    } finally {
      vi.unstubAllGlobals();
    }
    observe("walk", { bounded: remaining >= 0, paths });
  },
  check: (_d, observations, expected) =>
    differs("walk", "L5 linear cost", observations[0]?.value, expected) ?? pass,
  calibrations: [
    {
      name: "a full walk for every entry",
      law: "L5 linear cost",
      history: { enumerated: 0 },
      corrupt: (trace) =>
        trace.map((x) => ({ ...x, value: { ...(x.value as object), bounded: false } })),
    },
  ],
});
