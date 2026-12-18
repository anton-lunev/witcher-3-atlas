import { Schema } from "effect";
import { expect, test } from "vitest";
import { tallyGroups } from "../../src/data/completion.ts";
import {
  AtlasEntry,
  CompletionKeysFile,
  ContainersFile,
  Container,
  GwentCardId,
  HerbsFile,
  ObjectiveId,
  QuestId,
  SaveSnapshot,
} from "../../src/data/schema.ts";
import { buildJoinIndex } from "../../src/saves/join-index.ts";
import { ownedItemsOf, shownSaveOf } from "../../src/saves/owned.ts";
import {
  failedOf,
  fillUntracked,
  joinSnapshot,
  journalChains,
  labelOf,
  progressFileOf,
  progressFileSource,
  type SaveChoice,
  type SaveJoinIndex,
  savedStateOf,
  saveEvidence,
  showProgress,
  showProgressLoading,
  splitProgress,
} from "../../src/saves/progress.ts";
import { regionOfWorld, regionsByWorld } from "../../src/saves/worlds.ts";
import {
  decodeProgressFile,
  found,
  mergeProgress,
  type Progress,
} from "../../src/state/progress-model.ts";

const WORLD = "levels/land/land.w2w";
const entryOf = (herbTags: boolean) =>
  Schema.decodeSync(AtlasEntry)({
    schemaVersion: 1,
    gameBuild: "test",
    regions: [
      {
        id: "land",
        manifest: "data/regions/land/manifest.0.json",
        nameStringIds: [],
        worlds: [WORLD],
        ...(herbTags ? { herbTags: true } : {}),
      },
      {
        id: "winter",
        manifest: "data/regions/winter/manifest.0.json",
        nameStringIds: [],
        worlds: ["levels/winter/a.w2w", "levels/winter/b.w2w"],
      },
    ],
    locales: [],
    coverage: "coverage.json",
    legend: "legend.json",
  });
const entry = entryOf(true);
const completionKeys = Schema.decodeSync(CompletionKeysFile)({
  regions: [
    {
      region: "land",
      groups: [],
      tags: [
        ["feature:land/RoadSign/crossing", "crossing", "RoadSign"],
        ["feature:land/Harbor/crossing", "crossing", "Harbor"],
        ["feature:land/BanditCamp/camp", "camp", "BanditCamp"],
        ["feature:land/PlaceOfPower/stone", "stone", "PlaceOfPower"],
        ["container:land/W3Container/nest", "nest", "MonsterNest"],
      ],
    },
  ],
});
const herbs = (tagged: boolean) =>
  Schema.decodeSync(HerbsFile)({
    region: "land",
    kinds: [{ item: "herb_a", tables: [], templates: [], count: 2 }],
    floors: [],
    points: { x: [1, 2], y: [3, 4], z: [0, 0] },
    inside: [],
    ...(tagged ? { tags: ["HERB-1", ""], alsoTags: [[1, "HERB-2"]] } : {}),
  });
const HERB_1 = "feature:land/W3Herb/herb_a/1/3/0";
const HERB_2 = "feature:land/W3Herb/herb_a/2/4/0";

const quest = Schema.decodeSync(QuestId);
const objective = Schema.decodeSync(ObjectiveId);
const card = Schema.decodeSync(GwentCardId);

// `flagged`: atlas.json marks the region's herbs as tagged; it follows the herbs file unless a
// test sets it apart.
const joinIndex = (tagged = true, flagged = tagged): SaveJoinIndex => ({
  ...buildJoinIndex({
    entry: entryOf(flagged),
    completionKeys,
    gwent: undefined,
    regions: [{ id: entry.regions[0]!.id, herbs: herbs(tagged) }],
  }),
  quests: new Set([quest("Q"), quest("Q2")]),
  objectives: new Set([objective("Q/O1")]),
  containersByTag: new Map([["CHEST", "container:land/W3Container/chest"]]),
  cardsByIndex: new Map([
    [7, card("gwent_card_7")],
    [8, card("gwent_card_8")],
  ]),
});

const snapshot = (overrides: Partial<typeof SaveSnapshot.Encoded> = {}): SaveSnapshot =>
  Schema.decodeSync(SaveSnapshot)({
    saveVersion: 68,
    playthrough: "0123456789abcdef",
    world: WORLD,
    player: { x: 10, y: 20, z: 1, yaw: 90, level: 12 },
    known: ["camp", "stone"],
    discovered: ["crossing", "stone"],
    disabled: ["stone", "nest", "nowhere"],
    journal: [
      { guid: "G", status: "active" },
      { guid: "Q", parent: "G", status: "success" },
      { guid: "P", parent: "Q", status: "active" },
      { guid: "O1", parent: "P", status: "active" },
      { guid: "O2", parent: "P", status: "active" },
      { guid: "D", parent: "Q", status: "active" },
      { guid: "D1", parent: "D", status: "active" },
      { guid: "Q2", parent: "G", status: "failed" },
      { guid: "Q3", parent: "G", status: "active" },
      { guid: "P3", parent: "Q3", status: "active" },
      { guid: "O3", parent: "P3", status: "active" },
      { guid: "D3", parent: "Q3", status: "active" },
      { guid: "D31", parent: "D3", status: "active" },
      { guid: "C", status: "active" },
      { guid: "X", parent: "C", status: "active" },
    ],
    opened: ["CHEST", "HERB-1", "HERB-2", "LOST"],
    gwent: [
      [7, 2],
      [8, 0],
      [99, 1],
    ],
    trackedQuest: "Q2",
    ...overrides,
  });

const label = { file: "AutoSave_0001.sav", size: 100, modified: 1_000, kind: "auto" } as const;
const join = (snap = snapshot(), index = joinIndex()) =>
  joinSnapshot(snap, label, index, "build-1", 5_000);
const latest: SaveChoice = { mode: "latest" };
const progress = (entries: Progress["entries"]): Progress => ({ version: 1, entries });
const MARK = { manual: { source: "manual", state: "found" } } as const;

test("unread parts leave manual marks visible and provide no player position", () => {
  const source = join(
    Schema.decodeSync(SaveSnapshot)({
      saveVersion: 68,
      playthrough: "0123456789abcdef",
      world: WORLD,
      unread: (["journal", "player", "containers", "mapPins", "gwent"] as const).map((part) => ({
        part,
        reason: "damaged" as const,
      })),
    }),
  );
  expect(source.player).toBeUndefined();
  expect(source.label.level).toBeUndefined();
  const manual = progress({
    "quest:Q": MARK,
    "objective:Q/O1": MARK,
    "feature:land/BanditCamp/camp": MARK,
    "container:land/W3Container/chest": MARK,
    "container:land/W3Container/nest": MARK,
    [HERB_1]: MARK,
    "gwent:gwent_card_7": MARK,
  });
  expect(showProgress(manual, source, latest, saveEvidence(entry)).entries).toEqual(manual.entries);
});

test("an export with an unread journal keeps manual quest marks visible on import", () => {
  const { journal: _, ...rest } = snapshot();
  const source = join({ ...rest, unread: [{ part: "journal", reason: "damaged" }] });
  const manual = progress({ "quest:Q": MARK, "objective:Q/O1": MARK });
  const file = decodeProgressFile(JSON.stringify(progressFileOf(manual, source, "build-1")))!;
  const split = splitProgress(file);
  const imported = progressFileSource({
    save: split.save,
    label: file.save,
    previous: undefined,
    replace: false,
    atlasBuild: file.atlasBuild,
    now: 1,
  });
  expect(showProgress(split.manual, imported, latest, saveEvidence(entry)).entries).toEqual(
    showProgress(manual, source, latest, saveEvidence(entry)).entries,
  );
});

test.each([true, false])(
  "earlier active states cannot hide manual marks on unread parts (replace %s)",
  (replace) => {
    const index = joinIndex();
    const previous = join();
    const {
      journal: _,
      known: _known,
      disabled: _disabled,
      discovered: _discovered,
      ...rest
    } = snapshot();
    const partial = join({
      ...rest,
      unread: [
        { part: "journal", reason: "damaged" },
        { part: "mapPins", reason: "damaged" },
      ],
    });
    const manual = progress({ "objective:Q/O1": MARK, "feature:land/BanditCamp/camp": MARK });
    const file = progressFileOf(manual, partial, "build-1");
    const imported = progressFileSource({
      save: splitProgress(file).save,
      label: file.save,
      previous,
      replace,
      index,
      atlasBuild: file.atlasBuild,
      now: 1,
    });
    const shown = showProgress(manual, imported, latest, index.evidence);
    for (const key of Object.keys(manual.entries)) {
      expect(imported.entries[key]).toBe(previous.entries[key]);
      expect(shown.entries[key]).toEqual(MARK);
    }
    expect(found(shown, "quest:Q")).toBe(true);
    expect(found(shown, "feature:land/RoadSign/crossing")).toBe(true);
  },
);

test("manual marks hide learned recipes even when a save is available", () => {
  const source = join(snapshot({ knownRecipes: ["Fixture boots schematic"] }));
  expect(ownedItemsOf(shownSaveOf(source, latest)?.snapshot).size).toBe(1);
  expect(ownedItemsOf(shownSaveOf(source, { mode: "manual" })?.snapshot).size).toBe(0);
});

test("a world maps to its region; an unknown world gives no position, never an error", () => {
  const worlds = regionsByWorld(entry);
  expect(regionOfWorld(worlds, "levels\\winter\\b.w2w")).toBe("winter");
  expect(regionOfWorld(worlds, "Levels\\Winter\\B.w2w")).toBe("winter");
  expect(join().player).toEqual({ region: "land", x: 10, y: 20, z: 1, yaw: 90 });
  const lost = join(snapshot({ world: "levels/elsewhere/elsewhere.w2w" }));
  expect(lost.player?.region).toBeUndefined();
  expect(lost.label.region).toBeUndefined();
});

test("the label reads the kind from the name and the level and region from the save", () => {
  const index = joinIndex();
  const file = { name: "CheckPoint_12.sav", size: 4, lastModified: 9 };
  expect(labelOf(snapshot(), file, index)).toEqual({
    file: "CheckPoint_12.sav",
    size: 4,
    modified: 9,
    kind: "checkpoint",
    playthrough: "0123456789abcdef",
    level: 12,
    region: "land",
    saveVersion: 68,
  });
  expect(labelOf(snapshot(), { ...file, name: "save.sav" }, index).kind).toBe("other");
});

test("a shared tag marks the signpost and the harbour", () => {
  const { entries } = join();
  expect(entries["feature:land/RoadSign/crossing"]).toBe("discovered");
  expect(entries["feature:land/Harbor/crossing"]).toBe("discovered");
});

test("an activity pin: disabled is completed, else discovered, else known", () => {
  const { entries } = join();
  expect(entries["feature:land/PlaceOfPower/stone"]).toBe("completed");
  expect(entries["feature:land/BanditCamp/camp"]).toBe("known");
  // A nest pin that owns the nest's loot is marked under the nest's container key.
  expect(entries["container:land/W3Container/nest"]).toBe("completed");
});

test("a failed quest is completed with the Failed flag, and stored as failed", () => {
  const source = join();
  expect(source.entries["quest:Q"]).toBe("completed");
  expect(source.entries["quest:Q2"]).toBe("failed");
  expect(failedOf(source, "quest:Q2")).toBe(true);
  expect(failedOf(source, "quest:Q")).toBe(false);
  expect(savedStateOf(source, "quest:Q2")).toBe("failed");
  const shown = showProgress(progress({}), source, latest, joinIndex().evidence);
  expect(shown.entries["quest:Q2"]).toEqual({ save: { source: "save", state: "completed" } });
  expect(found(shown, "quest:Q2")).toBe(true);
  expect(source.trackedQuest).toBe("Q2");
  expect(source.journalQuests).toEqual(["Q", "Q2"]);
});

test("unmapped quests and objectives count as unmatched; descriptions and characters don't", () => {
  const source = join();
  expect(source.entries["objective:Q/O1"]).toBe("active");
  // O2 sits in a phase beside a known objective. Q3 is not on the atlas: it counts once, and its
  // objective O3 and description D31 do not, since under an unknown quest they look the same.
  expect(source.unmatched).toEqual({ quests: 1, objectives: 1, pins: 1, containers: 1 });
});

test("an owned card is completed under its gwent: key", () => {
  const { entries } = join();
  expect(entries["gwent:gwent_card_7"]).toBe("completed");
  expect(entries["gwent:gwent_card_8"]).toBeUndefined();
});

test("an opened container marks its container key, and a herb's tags and alsoTags its feature key", () => {
  const { entries } = join();
  expect(entries["container:land/W3Container/chest"]).toBe("completed");
  expect(entries[HERB_1]).toBe("completed");
  expect(entries[HERB_2]).toBe("completed");
});

const factContainers = Schema.decodeSync(ContainersFile)({
  region: "land",
  layers: [{ bundle: "b.bundle", depotPath: "levels/land/a.w2l", contentHash: "0" }],
  templates: [{ path: "chest.w2ent", params: [] }],
  floors: [],
  containers: (
    [
      ["stash", { sourceTag: "STASH", openedFact: "stash_opened" }],
      ["shelf", { openedFact: "shelf_opened" }],
      ["twin-1", { sourceTag: "TWIN-1", openedFact: "twins_opened" }],
      ["twin-2", { openedFact: "twins_opened" }],
      ["crate", { sourceTag: "CRATE" }],
      ["nest", { openedFact: "nest_opened" }],
    ] as const
  ).map(([name, fields], chunk) => ({
    id: `land/W3Container/${name}`,
    className: "W3Container",
    kind: "chest",
    position: { x: 0, y: 0, z: 0 },
    template: 0,
    source: { layer: 0, chunk },
    ...("openedFact" in fields ? { factOnOpen: fields.openedFact } : {}),
    ...fields,
  })),
});
const factIndex = () =>
  buildJoinIndex({
    entry,
    completionKeys,
    gwent: undefined,
    regions: [{ id: entry.regions[0]!.id, containers: factContainers }],
  });

test("a container's own opened fact marks it found where the opened list misses it", () => {
  const index = factIndex();
  const facts = ["stash_opened", "shelf_opened", "twins_opened", "unrelated"];
  const { entries, unmatched } = join(snapshot({ opened: [], facts }), index);
  expect(entries["container:land/W3Container/stash"]).toBe("completed");
  expect(entries["container:land/W3Container/shelf"]).toBe("completed");
  // Two containers share the fact, so it tells neither apart.
  expect(entries["container:land/W3Container/twin-1"]).toBeUndefined();
  expect(entries["container:land/W3Container/twin-2"]).toBeUndefined();
  expect(entries["container:land/W3Container/crate"]).toBeUndefined();
  expect(unmatched.containers).toBe(0);
  // A container with no IdTag is recorded through its own fact, else it is untracked.
  expect([...index.untracked].sort()).toEqual(["container:land/W3Container/twin-2"]);
  // A save without facts (version 64) still finds containers by their IdTags only.
  expect(join(snapshot({ opened: ["TWIN-1"] }), index).entries).toMatchObject({
    "container:land/W3Container/twin-1": "completed",
  });
  expect(join(snapshot({ opened: [] }), index).entries["container:land/W3Container/stash"]).toBe(
    undefined,
  );
});

test("a second region sharing the fact rules it out even on an older containers file", () => {
  const winter = entry.regions[1]!.id;
  const { openedFact: _, ...old } = factContainers.containers[1]!;
  const other = Schema.decodeSync(ContainersFile)({
    ...factContainers,
    region: winter,
    containers: [{ ...old, id: "winter/W3Container/shelf" }],
  });
  const index = buildJoinIndex({
    entry,
    completionKeys,
    gwent: undefined,
    regions: [
      { id: entry.regions[0]!.id, containers: factContainers },
      { id: winter, containers: other },
    ],
  });
  expect(index.containersByFact.has("shelf_opened")).toBe(false);
  expect(index.untracked.has("container:land/W3Container/shelf")).toBe(true);
});

test("openedFact is optional and must match a real factOnOpen", () => {
  const valid = Schema.is(Container);
  const stash = factContainers.containers[0]!;
  expect(valid({ ...stash, openedFact: "wrong" })).toBe(false);
  expect(valid({ ...stash, openedFact: "", factOnOpen: "" })).toBe(false);
  expect(valid({ ...stash, openedFact: "None", factOnOpen: "None" })).toBe(false);
  const { openedFact: _, ...old } = stash;
  expect(valid(old)).toBe(true);
});

test("without readable facts, only containers dependent on facts revert to manual marks", () => {
  const index = factIndex();
  const shelf = "container:land/W3Container/shelf";
  const stash = "container:land/W3Container/stash";
  const nest = "container:land/W3Container/nest";
  const manual = progress({ [shelf]: MARK, [stash]: MARK, [nest]: MARK });
  for (const saveVersion of [64, 66, 68] as const) {
    const source = join(snapshot({ saveVersion, disabled: [] }), index);
    const shown = showProgress(manual, source, latest, index.evidence);
    expect(found(shown, shelf)).toBe(true);
    expect(found(shown, stash)).toBe(false);
    expect(found(shown, nest)).toBe(false);
  }
  const empty = join(snapshot({ facts: [] }), index);
  expect(found(showProgress(manual, empty, latest, index.evidence), shelf)).toBe(false);
});

test("completion omits unknown quests and containers but counts manual marks and independent evidence", () => {
  const index = factIndex();
  const { journal: _, ...rest } = snapshot({ opened: ["STASH"] });
  const source = join(
    {
      ...rest,
      unread: [
        { part: "journal", reason: "damaged" },
        { part: "facts", reason: "damaged" },
      ],
    },
    index,
  );
  const shown = showProgress(progress({ "quest:Q": MARK }), source, latest, index.evidence);
  expect(
    tallyGroups(
      [
        { group: "secondary", keys: ["quest:Q", "quest:Q2"] },
        {
          group: "notable",
          keys: [
            "container:land/W3Container/shelf",
            "container:land/W3Container/stash",
            "container:land/W3Container/twin-2",
          ],
        },
      ],
      shown,
    ),
  ).toEqual([
    { group: "secondary", found: 1, total: 1 },
    { group: "notable", found: 1, total: 2 },
  ]);
});

test("an unread opened list cannot undo a mark when an alternative fact is silent", () => {
  const index = factIndex();
  const stash = "container:land/W3Container/stash";
  const crate = "container:land/W3Container/crate";
  const manual = progress({ [stash]: MARK, [crate]: MARK });
  const { opened: _, ...rest } = snapshot();
  for (const facts of [[], ["stash_opened"]]) {
    const source = join(
      { ...rest, facts, unread: [{ part: "containers", reason: "damaged" }] },
      index,
    );
    const file = progressFileOf(manual, source, "build-1");
    const imported = fillUntracked(
      progressFileSource({
        save: splitProgress(file).save,
        label: file.save,
        previous: undefined,
        replace: true,
        atlasBuild: file.atlasBuild,
        now: 1,
      }),
      index,
    );
    for (const current of [source, imported]) {
      const shown = showProgress(manual, current, latest, index.evidence);
      expect(shown.entries[crate]).toEqual(MARK);
      expect(shown.entries[stash]).toEqual(
        facts.length ? { save: { source: "save", state: "completed" } } : MARK,
      );
    }
  }
});

test("facts, opened tags and pins credit one completion per key", () => {
  const index = factIndex();
  const source = join(
    snapshot({ opened: ["STASH"], facts: ["stash_opened", "stash_opened", "nest_opened"] }),
    index,
  );
  const shown = showProgress(progress({}), source, latest, index.evidence);
  const keys = ["container:land/W3Container/stash", "container:land/W3Container/nest"];
  expect(tallyGroups([{ group: "notable", keys }], shown)).toEqual([
    { group: "notable", total: 2, found: 2 },
  ]);
});

test("herbs without IdTags are neither evidenced nor counted as unmatched", () => {
  const index = joinIndex(false);
  expect(index.evidence(HERB_1)).toBe(false);
  const source = join(snapshot(), index);
  expect(source.entries[HERB_1]).toBeUndefined();
  expect(source.unmatched.containers).toBe(0);
  const shown = showProgress(progress({ [HERB_1]: MARK }), source, latest, index.evidence);
  expect(found(shown, HERB_1)).toBe(true);
});

test("herbs count only where atlas.json marks them tagged, for the join and the evidence alike", () => {
  const index = joinIndex(true, false);
  expect(index.evidence(HERB_1)).toBe(false);
  expect(index.herbsByTag.size).toBe(0);
  expect(saveEvidence(entryOf(false))(HERB_1)).toBe(false);
  expect(saveEvidence(entryOf(true))(HERB_1)).toBe(true);
});

test("while the source loads, save-tracked keys show nothing; manual mode shows marks at once", () => {
  const index = joinIndex();
  const merchant = "feature:land/Blacksmith/smith";
  const manual = progress({ "quest:Q": MARK, [merchant]: MARK });
  const loading = showProgressLoading(manual, latest, index.evidence);
  expect(found(loading, "quest:Q")).toBe(false);
  expect(found(loading, merchant)).toBe(true);
  expect(showProgressLoading(manual, { mode: "manual" }, index.evidence)).toEqual(manual);
});

test("the save wins where it has evidence; the manual mark decides elsewhere", () => {
  const index = joinIndex();
  const source = join();
  const merchant = "feature:land/Blacksmith/smith";
  const missing = "container:land/W3Container/unopened";
  const manual = progress({ [missing]: MARK, [merchant]: MARK });
  const shown = showProgress(manual, source, latest, index.evidence);
  expect(found(shown, missing)).toBe(false);
  expect(found(shown, merchant)).toBe(true);
  expect(index.evidence(merchant)).toBe(false);
  expect(index.evidence("feature:land/RoadSign/crossing")).toBe(true);
  expect(index.evidence("feature:land/Beehive/hive")).toBe(false);
});

test("switching to manual marks and back preserves both sources", () => {
  const { evidence } = joinIndex();
  const manual = progress({ "quest:Q3": MARK, "feature:land/Blacksmith/smith": MARK });
  const source = join();
  const before = structuredClone(manual);
  const shown = showProgress(manual, source, latest, evidence);
  expect(found(shown, "quest:Q")).toBe(true);
  expect(showProgress(manual, source, { mode: "manual" }, evidence)).toEqual(before);
  expect(showProgress(manual, undefined, latest, evidence)).toEqual(before);
  expect(showProgress(manual, source, latest, evidence)).toEqual(shown);
  expect(manual).toEqual(before);
});

test("export writes both sources, failed as completed, with the label under save", () => {
  const source = join();
  const manual = progress({ "quest:Q2": MARK, "feature:land/Blacksmith/smith": MARK });
  const file = progressFileOf(manual, source, "build-1");
  expect(file.entries["quest:Q2"]).toEqual({
    manual: { source: "manual", state: "found" },
    save: { source: "save", state: "completed" },
  });
  expect(file.entries["feature:land/Blacksmith/smith"]).toEqual(MARK);
  expect(file.save).toEqual({ ...source.label });
  const read = decodeProgressFile(JSON.stringify(file));
  expect(read?.save).toEqual(source.label);
  expect(read?.entries["quest:Q2"]?.save?.state).toBe("completed");
});

test("Merge and Replace act per source: manual marks and save entries never cross", () => {
  const incoming = progress({
    "quest:Q": { save: { source: "save", state: "completed" } },
    "feature:land/BanditCamp/camp": { save: { source: "save", state: "disabled" } },
    "feature:land/Blacksmith/smith": MARK,
  });
  const { manual, save } = splitProgress(incoming);
  expect(manual).toEqual(progress({ "feature:land/Blacksmith/smith": MARK }));
  expect(save).toEqual({ "quest:Q": "completed", "feature:land/BanditCamp/camp": "completed" });

  const current = progress({ "quest:Q3": MARK });
  expect(mergeProgress(current, manual).entries).toEqual({
    "quest:Q3": MARK,
    "feature:land/Blacksmith/smith": MARK,
  });

  const previous = progressFileSource({
    save: { "quest:Q2": "failed" },
    label: undefined,
    previous: undefined,
    replace: false,
    atlasBuild: "build-1",
    now: 1,
  });
  const options = { save, label: join().label, previous, atlasBuild: "build-1", now: 2 };
  const merged = progressFileSource({ ...options, replace: false });
  expect(merged.entries).toEqual({ ...save, "quest:Q2": "failed" });
  expect(merged.label).toMatchObject({
    playthrough: "0123456789abcdef",
    imported: true,
    level: 12,
  });
  expect(merged.snapshot).toBeUndefined();
  expect(merged.journalQuests).toEqual(["Q", "Q2"]);
  expect(progressFileSource({ ...options, replace: true }).entries).toEqual(save);
});

test("a source joined under another build is joined again from its snapshot", () => {
  const source = join(snapshot(), joinIndex(false));
  expect(source.entries[HERB_1]).toBeUndefined();
  const again = joinSnapshot(
    source.snapshot!,
    source.label,
    joinIndex(),
    "build-2",
    source.syncedAt,
  );
  expect(again.atlasBuild).toBe("build-2");
  expect(again.entries[HERB_1]).toBe("completed");
  expect(again.label).toEqual(source.label);
  expect(again.syncedAt).toBe(source.syncedAt);
});

test("journal matches agree with full ancestor walks, including loops and overwritten parents", () => {
  for (let seed = 1; seed <= 100; seed++) {
    const journal = Array.from({ length: 80 }, (_, i) => ({
      guid: String(i % 67),
      parent: String((i * seed + seed * seed) % 79),
      status: "active" as const,
    }));
    const parents = new Map(journal.map(({ guid, parent }) => [guid, parent]));
    const expected = new Map<string, string[]>();
    for (const { guid } of journal) {
      const chain = [guid];
      let parent = parents.get(guid);
      while (parent !== undefined && !chain.includes(parent)) {
        chain.unshift(parent);
        parent = parents.get(parent);
      }
      if (chain.length === 2 || chain.length === 4) expected.set(guid, chain);
    }
    expect(journalChains(journal)).toEqual(expected);
  }
});

test("a deep journal retains only the quest and objective paths", () => {
  const journal = Array.from({ length: 56000 }, (_, i) => ({
    guid: String(i),
    ...(i === 0 ? {} : { parent: String(i - 1) }),
    status: "success" as const,
  }));
  expect(journalChains(journal)).toEqual(
    new Map([
      ["1", ["0", "1"]],
      ["3", ["0", "1", "2", "3"]],
    ]),
  );
});
