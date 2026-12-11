import { join } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import {
  InteriorIndex,
  QuestIndex,
  type QuestLocation,
  RegionId,
  RegionManifest,
  WorldPosition,
} from "../../src/data/schema.ts";
import {
  type CookedQuestPin,
  type JournalQuest,
  type QuestSources,
  createTagIndex,
  outsideMap,
  playOrderOf,
  readQuestSources,
  resolveQuests,
} from "../../tools/extract/quests.ts";
import type { StartMarker } from "../../tools/extract/quest-starts.ts";
import type { RegionSource } from "../../tools/extract/regions.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { corruptInput, emptyDir, fixtureGame, gameWith, loadAtlas, readJson } from "./helpers.ts";

const gameRoot = fixtureGame();

const Q1 = "A0000000-00000000-00000000-00000001";
const Q2 = "A0000000-00000000-00000000-00000002";
const objective = (quest: string, n: string): string =>
  `${quest}/B0000000-00000000-00000000-0000000${n}`;
const LAYER = "levels/fixture_land/quests/fixture_errand.w2l";
const layer = (index: number) => ({
  join: "layer-entity",
  bundle: "startup.bundle",
  depotPath: LAYER,
  index,
});

const extract = async () => {
  const out = emptyDir();
  await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  const { manifest, regionDir, coverage, strings } = loadAtlas(out, "fixture-land");
  const file = (name: string | undefined): unknown => readJson(join(regionDir, name!));
  return {
    quests: Schema.decodeUnknownSync(QuestIndex)(file(manifest.files.quests)),
    interiors: Schema.decodeUnknownSync(InteriorIndex)(file(manifest.files.interiors)),
    coverage,
    strings,
    questsFile: manifest.files.quests!,
  };
};

let data: Awaited<ReturnType<typeof extract>>;
beforeAll(async () => {
  data = await extract();
}, 120_000);

const quest = (id: string) => data.quests.quests.find((candidate) => candidate.id === id)!;
const locations = (questId: string, n: string): ReadonlyArray<QuestLocation> =>
  quest(questId).objectives.find((candidate) => candidate.id === objective(questId, n))!.locations;

test("a quest is listed with its type, expansion, title and journal; quests without a region or a title are not", () => {
  expect(data.quests.region).toBe("fixture-land");
  expect(
    data.quests.quests.map(({ id, type, expansion, titleStringId, journal }) => ({
      id,
      type,
      expansion,
      titleStringId,
      journal,
    })),
  ).toEqual([
    {
      id: Q1,
      type: "secondary",
      expansion: "base",
      titleStringId: "9000400",
      journal: {
        bundle: "startup.bundle",
        depotPath: "gameplay/journal/quests/fixture_errand.journal",
      },
    },
    {
      id: Q2,
      type: "contract",
      expansion: "hearts-of-stone",
      titleStringId: "9000413",
      journal: {
        bundle: "ep1.bundle",
        depotPath: "dlc/ep1/journal/quests/fixture_contract.journal",
      },
    },
  ]);
});

test("a quest carries its level from the tables and its journal entries in the journal's order", () => {
  expect(data.quests.levelLabelStringId).toBe("9000420");
  expect(
    data.quests.quests.map(({ id, level, descriptionStringIds }) => [
      id,
      level,
      descriptionStringIds,
    ]),
  ).toEqual([
    [Q1, 7, ["9000417", "9000418"]],
    [Q2, 12, ["9000419"]],
  ]);
  expect(data.strings.strings).toMatchObject({
    "9000417": "A notice at the crossing<br>asks for a helping hand.",
    "9000420": "Suggested level",
  });
  expect(data.coverage.sources.filter((source) => source.family === "quest-levels")).toEqual([
    { family: "quest-levels", found: 2, emitted: 2, skipped: [] },
    { family: "quest-levels", region: "fixture-land", found: 2, emitted: 2, skipped: [] },
  ]);
});

test("objectives keep the journal's order, and stage and branch come from the phases and the stored flag", () => {
  expect(
    quest(Q1).objectives.map(({ id, order, stage, branch, textStringId, count }) => ({
      id,
      order,
      stage,
      branch,
      textStringId,
      count,
    })),
  ).toEqual([
    {
      id: objective(Q1, "1"),
      order: 0,
      stage: 0,
      branch: undefined,
      textStringId: "9000401",
      count: undefined,
    },
    {
      id: objective(Q1, "2"),
      order: 1,
      stage: 0,
      branch: undefined,
      textStringId: "9000402",
      count: 3,
    },
    {
      id: objective(Q1, "3"),
      order: 2,
      stage: 1,
      branch: 1,
      textStringId: "9000403",
      count: undefined,
    },
    {
      id: objective(Q1, "4"),
      order: 3,
      stage: 1,
      branch: 2,
      textStringId: "9000404",
      count: undefined,
    },
    {
      id: objective(Q1, "5"),
      order: 4,
      stage: 2,
      branch: undefined,
      textStringId: "9000405",
      count: undefined,
    },
    {
      id: objective(Q1, "6"),
      order: 5,
      stage: 2,
      branch: undefined,
      textStringId: "9000406",
      count: undefined,
    },
    {
      id: objective(Q1, "7"),
      order: 6,
      stage: 2,
      branch: undefined,
      textStringId: "9000407",
      count: undefined,
    },
    {
      id: objective(Q1, "8"),
      order: 7,
      stage: 2,
      branch: undefined,
      textStringId: "9000408",
      count: undefined,
    },
    {
      id: objective(Q1, "9"),
      order: 8,
      stage: 2,
      branch: undefined,
      textStringId: "9000409",
      count: undefined,
    },
    {
      id: objective(Q1, "A"),
      order: 9,
      stage: 2,
      branch: undefined,
      textStringId: "9000410",
      count: undefined,
    },
    {
      id: objective(Q1, "B"),
      order: 10,
      stage: 2,
      branch: undefined,
      textStringId: "9000411",
      count: undefined,
    },
  ]);
});

test("objectives take their play order from the quest graph, and those it never reaches come last", () => {
  // The fixture's play graph activates the orchard, then the notice, then the strongbox; the input's
  // shortcut to the notice and the strongbox's loop back to the orchard do not change that. The
  // objectives it never reaches follow in journal order.
  expect(
    quest(Q1)
      .objectives.toSorted((a, b) => (a.playOrder ?? 0) - (b.playOrder ?? 0))
      .map(({ id }) => id.slice(-1)),
  ).toEqual(["2", "1", "5", "3", "4", "6", "7", "8", "9", "A", "B"]);
  // The eight it never reaches carry the flag the journal lists them apart by.
  expect(
    quest(Q1)
      .objectives.filter(({ orderUnknown }) => orderUnknown === true)
      .map(({ id }) => id.slice(-1)),
  ).toEqual(["3", "4", "6", "7", "8", "9", "A", "B"]);
  expect(quest(Q1).objectives.filter(({ orderUnknown }) => orderUnknown === undefined).length).toBe(
    3,
  );
  // The graph reaches none of quest 2's objectives: no play order and no flag, the journal's stands.
  expect(quest(Q2).objectives.map(({ playOrder }) => playOrder)).toEqual([undefined]);
  expect(quest(Q2).objectives.map(({ orderUnknown }) => orderUnknown)).toEqual([undefined]);
  expect(
    data.coverage.sources.filter(
      ({ family, region }) => /play-order/.test(family) && region === undefined,
    ),
  ).toEqual([
    {
      family: "quest-objective-play-order",
      found: 12,
      emitted: 3,
      skipped: [{ reason: "not-reached-by-graph", count: 9 }],
    },
    {
      family: "quest-play-order",
      found: 2,
      emitted: 0,
      skipped: [
        { reason: "journal-order", count: 1 },
        { reason: "partly-journal-order", count: 1 },
      ],
    },
  ]);
});

test("an objective the graph never reaches comes after every reached one, in journal order", () => {
  const steps = new Map([
    ["c", 1],
    ["a", 5],
    ["e", 3],
  ]);
  // Journal order a b c d e f: c, e and a by depth, then b, d and f.
  expect(playOrderOf(steps, ["a", "b", "c", "d", "e", "f"])).toEqual({
    reached: 3,
    ranks: [2, 3, 0, 4, 1, 5],
    unreached: [false, true, false, true, false, true],
  });
  // Nothing reached: no rank and nothing singled out.
  expect(playOrderOf(undefined, ["a", "b"])).toEqual({
    reached: 0,
    ranks: undefined,
    unreached: [false, false],
  });
});

test("two quests that share an objective GUID get two objective IDs", () => {
  expect(quest(Q2).objectives.map((candidate) => candidate.id)).toEqual([objective(Q2, "1")]);
  const ids = data.quests.quests.flatMap((candidate) =>
    candidate.objectives.map((entry) => entry.id),
  );
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids).toHaveLength(12);
});

test("a point pin takes the placed entity's position, its evidence and the feature standing there", () => {
  expect(locations(Q1, "1")).toEqual([
    {
      _tag: "Point",
      tag: "fq_board",
      position: { x: 60, y: -60, z: 5 },
      featureId: "fixture-land/NoticeBoard/fixture_quest_board",
      evidence: layer(1),
    },
  ]);
  expect(locations(Q1, "3")).toEqual([
    { _tag: "Point", tag: "fq_miller", position: { x: 90, y: -120, z: 4 }, evidence: layer(3) },
  ]);
});

test("a pin with a radius is a search area, and a placed entity wins over the cooked record", () => {
  expect(locations(Q1, "2")).toEqual([
    {
      _tag: "SearchArea",
      tag: "fq_orchard",
      centre: { x: 120, y: -80, z: 6 },
      radius: 25,
      evidence: layer(2),
    },
  ]);
});

test("a pin inside an interior carries the floor, and one above it does not", () => {
  const vault = data.interiors.interiors.find((interior) =>
    interior.entrances.some(
      (entrance) => entrance.featureId === "fixture-land/Entrance/fixture_quest_vault_entrance",
    ),
  )!;
  const floorId = vault.floors[0]!.id;
  expect(locations(Q1, "5")).toEqual([
    {
      _tag: "Point",
      tag: "fq_strongbox",
      position: { x: 170, y: -170, z: 5 },
      floorId,
      evidence: layer(5),
    },
  ]);
  expect(locations(Q1, "4")).toEqual([
    { _tag: "Point", tag: "fq_baker", position: { x: 160, y: -180, z: 20 }, evidence: layer(4) },
  ]);
});

test("a pin that starts disabled is a conditional target around its location", () => {
  const [door] = locations(Q1, "9");
  expect(door?._tag).toBe("ConditionalTarget");
  expect(door?._tag === "ConditionalTarget" && door.condition).toBe("disabled-at-start");
  expect(
    door?._tag === "ConditionalTarget" && door.target._tag === "Point" && door.target.position,
  ).toEqual({ x: 180, y: -160, z: 5 });
  expect(
    door?._tag === "ConditionalTarget" && door.target._tag === "Point" && door.target.floorId,
  ).toBeTypeOf("string");
});

test("a spawned character is a mobile target with the cached positions of files that name no other world", () => {
  expect(locations(Q1, "7")).toEqual([
    {
      _tag: "MobileTarget",
      entityTag: "fq_courier",
      knownPositions: [
        { x: 110, y: -100, z: 5 },
        { x: 112, y: -102, z: 5 },
        { x: 114, y: -104, z: 5 },
      ],
      evidence: [
        {
          join: "community",
          bundle: "startup.bundle",
          depotPath: "gameplay/community/fixture_courier.w2comm",
          index: 0,
        },
        {
          join: "community",
          bundle: "startup.bundle",
          depotPath: "gameplay/community/fixture_courier_road.w2comm",
          index: 0,
        },
      ],
    },
  ]);
  expect(locations(Q1, "8")).toEqual([
    {
      _tag: "MobileTarget",
      entityTag: "fq_trader",
      knownPositions: [],
      evidence: [
        {
          join: "community",
          bundle: "startup.bundle",
          depotPath: "gameplay/community/fixture_trader.w2comm",
          index: 0,
        },
      ],
    },
  ]);
});

test("one pin placed twice gives two points; the other pins of the objective keep their order", () => {
  expect(locations(Q1, "B")).toEqual([
    { _tag: "Point", tag: "fq_ferry", position: { x: 70, y: -180, z: 2 }, evidence: layer(8) },
    { _tag: "Point", tag: "fq_ferry", position: { x: 75, y: -185, z: 2 }, evidence: layer(7) },
    { _tag: "Unresolved", tag: "fq_nowhere", reason: "not-found" },
    { _tag: "Unresolved", reason: "no-tag" },
    {
      _tag: "MobileTarget",
      entityTag: "fq_roaster",
      knownPositions: [],
      evidence: [
        {
          join: "community",
          bundle: "startup.bundle",
          depotPath: "gameplay/community/fixture_roaster.w2comm",
          index: 0,
        },
      ],
    },
  ]);
});

test("nothing is placed without a stored position", () => {
  expect(locations(Q1, "6")).toEqual([{ _tag: "Unresolved", reason: "no-map-pin" }]);
  expect(locations(Q1, "A")).toEqual([
    { _tag: "Unresolved", tag: "fq_outpost", reason: "other-region" },
  ]);
  const text = JSON.stringify(data.quests);
  expect(text).not.toContain('{"x":0,"y":0,"z":0}');
  expect(text).not.toContain('{"x":1,"y":1,"z":1}');
  expect(text).not.toContain('{"x":150,"y":-60,"z":5}');
  expect(text).not.toContain('{"x":0.5,"y":0.5,"z":0.5}');
});

test("the cooked quest pin is the fallback, with the journal's radius", () => {
  const [tracks] = locations(Q2, "1");
  expect(
    tracks?._tag === "SearchArea" && {
      tag: tracks.tag,
      centre: tracks.centre,
      radius: tracks.radius,
      join: tracks.evidence.join,
    },
  ).toEqual({
    tag: "fq_tracks",
    centre: { x: 130, y: -140, z: 3 },
    radius: 12,
    join: "cooked-quest-pin",
  });
});

test("the coverage report counts what was found, listed and left out, and why", () => {
  const pinsSkipped = [
    { reason: "mobile-no-position", count: 1 },
    { reason: "mobile-other-world", count: 1 },
    { reason: "no-tag", count: 1 },
    { reason: "not-found", count: 1 },
    { reason: "objective-not-listed", count: 1 },
    { reason: "other-region", count: 1 },
  ];
  const rows = data.coverage.sources.filter((source) =>
    ["quests", "quest-objectives", "quest-pins"].includes(source.family),
  );
  expect(rows).toEqual([
    {
      family: "quest-objectives",
      found: 16,
      emitted: 12,
      skipped: [
        { reason: "no-text", count: 2 },
        { reason: "no-world", count: 1 },
        { reason: "quest-no-title", count: 1 },
      ],
    },
    {
      family: "quest-objectives",
      region: "fixture-land",
      found: 15,
      emitted: 12,
      skipped: [
        { reason: "no-text", count: 2 },
        { reason: "quest-no-title", count: 1 },
      ],
    },
    { family: "quest-pins", found: 15, emitted: 9, skipped: pinsSkipped },
    { family: "quest-pins", region: "fixture-land", found: 15, emitted: 9, skipped: pinsSkipped },
    {
      family: "quests",
      found: 4,
      emitted: 2,
      skipped: [
        { reason: "no-title", count: 1 },
        { reason: "no-world", count: 1 },
      ],
    },
    {
      family: "quests",
      region: "fixture-land",
      found: 3,
      emitted: 2,
      skipped: [{ reason: "no-title", count: 1 }],
    },
  ]);
  const unresolved = data.coverage.unresolved.filter(
    (entry) => entry.kind === "quest" || entry.kind === "quest-pin",
  );
  expect(unresolved).toEqual([
    {
      kind: "quest",
      reference: "gameplay/journal/quests/fixture_debug.journal",
      reason: "no-title",
    },
    {
      kind: "quest",
      reference: "gameplay/journal/quests/fixture_wide_world.journal",
      reason: "no-world",
    },
    { kind: "quest-pin", reference: `${objective(Q1, "A")}#fq_outpost`, reason: "other-region" },
    { kind: "quest-pin", reference: `${objective(Q1, "B")}#`, reason: "no-tag" },
    { kind: "quest-pin", reference: `${objective(Q1, "B")}#fq_nowhere`, reason: "not-found" },
  ]);
});

test("listed text is shipped and text that is not listed is not", () => {
  expect(data.strings.strings).toMatchObject({
    "9000400": "The Fixture Errand",
    "9000411": "Check the ferry landing.",
    "9000414": "Track the beast.",
  });
  expect("9000415" in data.strings.strings).toBe(false);
  expect("9000416" in data.strings.strings).toBe(false);
});

/** One quest of one objective with one pin, `fq_locker`, whose cooked records are `records`; resolved with `markers`. */
const resolveLockers = (
  records: ReadonlyArray<CookedQuestPin>,
  markers: ReadonlyArray<StartMarker> = [],
) => {
  const region: RegionSource = {
    id: Schema.decodeSync(RegionId)("fixture-land"),
    gameWorld: "fixture_land",
    worldDirs: ["fixture_land"],
    worlds: ["levels/fixture_land/fixture_land.w2w"],
    areaNames: [],
    nameKeys: [],
    pinFiles: [],
    questPinFiles: ["lockers.w2qm"],
  };
  const journal: JournalQuest = {
    guid: Q1,
    bundle: "startup.bundle",
    depotPath: "lockers.journal",
    baseName: "lockers",
    titleStringId: 1,
    descriptionStringIds: [],
    type: "main",
    expansion: "base",
    area: 1,
    phases: [
      [
        {
          guid: "B0000000-00000000-00000000-00000001",
          titleStringId: 2,
          count: undefined,
          mutuallyExclusive: false,
          area: undefined,
          pins: [{ tag: "fq_locker", radius: 0, enabledAtStartup: true }],
        },
      ],
    ],
  };
  return resolveQuests(
    region,
    {
      sources: {
        journals: [journal],
        areas: new Map([[1, region.id]]),
        spawns: new Map(),
        questPins: new Map([["lockers.w2qm", records]]),
        starts: { markers, unattributed: [] },
        levels: new Map(),
        walks: new Map(),
        phases: new Map(),
        givers: {
          templates: new Map(),
          trees: new Set(),
          communities: [],
          inScenes: new Set(),
          inQuestGraphs: new Set(),
        },
      },
      places: createTagIndex(),
      features: [],
      floorAt: undefined,
    },
    {
      version: 164,
      languageKey: 0,
      strings: new Map([
        [1, "Lockers"],
        [2, "Open them."],
      ]),
      keys: new Map(),
    },
  );
};
const at = (x: number) => Schema.decodeSync(WorldPosition)({ x, y: 0, z: 0 });
const locker = (index: number, positions: ReadonlyArray<WorldPosition>): CookedQuestPin => ({
  tag: "fq_locker",
  bundle: "startup.bundle",
  depotPath: "lockers.w2qm",
  index,
  positions,
});
const cooked = (recordIndex: number) => ({
  join: "cooked-quest-pin",
  bundle: "startup.bundle",
  depotPath: "lockers.w2qm",
  index: recordIndex,
});

test("a tag with several cooked records gives one location per distinct position, each naming its record", () => {
  const { index } = resolveLockers([locker(0, [at(5)]), locker(1, [at(1), at(5)])]);
  const quest = index.quests[0];
  expect(quest?.objectives[0]?.locations).toEqual([
    { _tag: "Point", tag: "fq_locker", position: at(1), evidence: cooked(1) },
    { _tag: "Point", tag: "fq_locker", position: at(5), evidence: cooked(0) },
  ]);
});

test("a start whose tag lies at two positions gives two starts of one marker, in pin order", () => {
  // The game posts an errand on every notice board that carries the board tag.
  const marker: StartMarker = {
    quest: Q1,
    marker: "notice-board",
    tag: "fq_locker",
    bundle: "startup.bundle",
    depotPath: "lockers.w2phase",
    chunk: 7,
  };
  const { index } = resolveLockers([locker(0, [at(5), at(1)])], [marker]);
  const quest = index.quests[0];
  const graph = { bundle: "startup.bundle", depotPath: "lockers.w2phase", index: 7 };
  expect(quest?.starts).toEqual([
    {
      marker: "notice-board",
      graph,
      location: { _tag: "Point", tag: "fq_locker", position: at(1), evidence: cooked(0) },
    },
    {
      marker: "notice-board",
      graph,
      location: { _tag: "Point", tag: "fq_locker", position: at(5), evidence: cooked(0) },
    },
  ]);
});

test("an unresolved start names its quest and tag in coverage", () => {
  const { unresolved } = resolveLockers(
    [locker(0, [at(1)])],
    [
      {
        quest: Q1,
        marker: "notice-board",
        tag: "missing_board",
        bundle: "startup.bundle",
        depotPath: "lockers.w2phase",
        chunk: 7,
      },
    ],
  );
  expect(unresolved).toEqual([
    { kind: "quest-start", reference: `${Q1}#missing_board`, reason: "not-found" },
  ]);
});

test.each([
  ["count", 1.5, "count 1.5 is not a whole number"],
  ["count", -1, "count -1 is not a whole number"],
  ["count", Infinity, "count is not a finite number"],
  ["world", NaN, "world is not a finite number"],
])("a malformed objective %s (%s) names the journal", (field, value, reason) => {
  const journal = writeResource({
    chunks: [
      {
        className: "CJournalResource",
        properties: [prop("entry", "handle:CJournalBase", { chunk: 1 })],
      },
      {
        className: "CJournalQuest",
        parent: 0,
        properties: [
          prop("guid", "CGUID", Q1),
          prop("children", "array:2,0,ptr:CJournalContainerEntry", [{ chunk: 2 }]),
        ],
      },
      {
        className: "CJournalQuestPhase",
        parent: 1,
        properties: [prop("children", "array:2,0,ptr:CJournalContainerEntry", [{ chunk: 3 }])],
      },
      { className: "CJournalQuestObjective", parent: 2, properties: [prop(field, "Float", value)] },
    ],
  });
  const file = "gameplay/journal/quests/broken.journal";
  expect(corruptInput(() => readQuestSources(gameWith({ [file]: journal }), []))).toMatchObject({
    file,
    reason: `chunk 3: ${reason}`,
  });
});

test("a children reference above the chunk count is corrupt input that names the journal and the quest chunk", () => {
  const journal = writeResource({
    chunks: [
      {
        className: "CJournalResource",
        properties: [prop("entry", "handle:CJournalBase", { chunk: 1 })],
      },
      {
        className: "CJournalQuest",
        parent: 0,
        properties: [
          prop("guid", "CGUID", Q1),
          prop("children", "array:2,0,ptr:CJournalContainerEntry", [
            // A handle stores its chunk index plus one; the writer refuses a chunk the file lacks.
            { raw: Uint8Array.of(8, 0, 0, 0) },
          ]),
        ],
      },
    ],
  });
  const error = corruptInput(() =>
    readQuestSources(gameWith({ "gameplay/journal/quests/broken.journal": journal }), []),
  );
  expect(error.file).toBe("gameplay/journal/quests/broken.journal");
  // This pins the stored-fields prefix `chunk 1: children `, which held before
  // `childrenOf` named its parent too. The CR2W reader refuses a reference above
  // the chunk count, so `chunks("children")` throws first. `childrenOf`'s own
  // "points at chunk N" text is a backstop that real input cannot reach, and no
  // test reaches it.
  expect(error.reason).toMatch(/^chunk 1: children /);
});

test("a second run writes the same quest file", { timeout: 120_000 }, async () => {
  expect((await extract()).questsFile).toBe(data.questsFile);
  expect(data.questsFile).toMatch(/^quests\.[0-9a-f]{16}\.json$/);
});

test("a stored position outside the region's bounds stays in the index and is reported once per location", () => {
  const evidence = { join: "layer-entity", bundle: "b.bundle", depotPath: "l.w2l", index: 0 };
  const at = (x: number, y: number) => ({ x, y, z: 0 });
  const quest = "A0000000-00000000-00000000-00000001";
  const objective = `${quest}/B0000000-00000000-00000000-00000002`;
  const index = Schema.decodeUnknownSync(QuestIndex)({
    region: "fixture-land",
    quests: [
      {
        id: quest,
        type: "secondary",
        titleStringId: "1",
        expansion: "base",
        journal: { bundle: "b.bundle", depotPath: "q.journal" },
        starts: [
          {
            marker: "notice-board",
            graph: { bundle: "b.bundle", depotPath: "q.w2phase", index: 0 },
            location: { _tag: "Point", tag: "board", position: at(0, 120), evidence },
          },
        ],
        objectives: [
          {
            id: objective,
            order: 0,
            stage: 0,
            textStringId: "2",
            locations: [
              { _tag: "Point", tag: "inside", position: at(100, 100), evidence },
              {
                _tag: "ConditionalTarget",
                condition: "disabled-at-start",
                target: { _tag: "SearchArea", tag: "west", centre: at(-1, 0), radius: 5, evidence },
              },
              {
                _tag: "MobileTarget",
                entityTag: "walker",
                knownPositions: [at(0, 0), at(0, -5), at(200, 0)],
                evidence: [evidence],
              },
              { _tag: "Unresolved", tag: "nowhere", reason: "not-found" },
            ],
          },
        ],
      },
    ],
  });
  const bounds = Schema.decodeSync(RegionManifest.fields.bounds)({
    minX: 0,
    minY: 0,
    maxX: 100,
    maxY: 100,
  });
  const rows = outsideMap(index, bounds);
  expect(rows).toEqual(
    [`${quest}#board`, `${objective}#west`, `${objective}#walker`].map((reference) => ({
      kind: "quest-outside-map",
      reference,
      reason: "outside-bounds",
    })),
  );
});

test("a quest that is not a main quest leaves out a predecessor of more than three quests", () => {
  const region: RegionSource = {
    id: Schema.decodeSync(RegionId)("fixture-land"),
    gameWorld: "fixture_land",
    worldDirs: ["fixture_land"],
    worlds: ["levels/fixture_land/fixture_land.w2w"],
    areaNames: [],
    nameKeys: [],
    pinFiles: [],
    questPinFiles: [],
  };
  const guid = (n: number) => `C0000000-00000000-00000000-0000000${n}`;
  const journal = (n: number, type: JournalQuest["type"]): JournalQuest => ({
    guid: guid(n),
    bundle: "startup.bundle",
    depotPath: `q${n}.journal`,
    baseName: `q${n}`,
    titleStringId: n,
    descriptionStringIds: [],
    type,
    expansion: "base",
    area: 1,
    phases: [],
  });
  // Quest 1 is the gate before quests 3 to 6; quest 2 comes before quest 4 alone.
  const block = { bundle: "startup.bundle", depotPath: "gate.w2phase", chunk: 1 };
  const walk = (...before: ReadonlyArray<number>) => ({
    clues: [],
    after: before.map((n) => ({ quest: guid(n), block })),
  });
  const { index } = resolveQuests(
    region,
    {
      sources: {
        journals: [
          journal(1, "main"),
          journal(2, "secondary"),
          journal(3, "main"),
          journal(4, "secondary"),
          journal(5, "contract"),
          journal(6, "treasure-hunt"),
        ],
        areas: new Map([[1, region.id]]),
        spawns: new Map(),
        questPins: new Map(),
        starts: { markers: [], unattributed: [] },
        levels: new Map(),
        walks: new Map([
          [guid(3), walk(1)],
          [guid(4), walk(1, 2)],
          [guid(5), walk(1)],
          [guid(6), walk(1)],
        ]),
        phases: new Map(),
        givers: {
          templates: new Map(),
          trees: new Set(),
          communities: [],
          inScenes: new Set(),
          inQuestGraphs: new Set(),
        },
      },
      places: createTagIndex(),
      features: [],
      floorAt: undefined,
    },
    {
      version: 164,
      languageKey: 0,
      strings: new Map([1, 2, 3, 4, 5, 6].map((n) => [n, `Quest ${n}`])),
      keys: new Map(),
    },
  );
  expect(
    index.quests.map((quest) => [
      quest.titleStringId,
      quest.after?.map((each) => each.titleStringId),
    ]),
  ).toEqual([
    ["1", undefined],
    ["2", undefined],
    ["3", ["1"]],
    ["4", ["2"]],
    ["5", undefined],
    ["6", undefined],
  ]);
});

test("quests of one title are numbered parts: a success before the other first, else the sooner activation", () => {
  const region: RegionSource = {
    id: Schema.decodeSync(RegionId)("fixture-land"),
    gameWorld: "fixture_land",
    worldDirs: ["fixture_land"],
    worlds: ["levels/fixture_land/fixture_land.w2w"],
    areaNames: [],
    nameKeys: [],
    pinFiles: [],
    questPinFiles: [],
  };
  const guid = (n: number) => `D0000000-00000000-00000000-0000000${n}`;
  const journal = (n: number, title: number): JournalQuest => ({
    guid: guid(n),
    bundle: "startup.bundle",
    depotPath: `q${n}.journal`,
    baseName: `q${n}`,
    titleStringId: title,
    descriptionStringIds: [],
    type: "secondary",
    expansion: "base",
    area: 1,
    phases: [],
  });
  const block = { bundle: "startup.bundle", depotPath: "parts.w2phase", chunk: 1 };
  const partsOf = (walks: QuestSources["walks"], steps: ReadonlyMap<string, number>) =>
    resolveQuests(
      region,
      {
        sources: {
          journals: [journal(1, 1), journal(2, 1), journal(3, 2)],
          areas: new Map([[1, region.id]]),
          spawns: new Map(),
          questPins: new Map(),
          starts: { markers: [], unattributed: [] },
          levels: new Map(),
          walks,
          steps,
          phases: new Map(),
          givers: {
            templates: new Map(),
            trees: new Set(),
            communities: [],
            inScenes: new Set(),
            inQuestGraphs: new Set(),
          },
        },
        places: createTagIndex(),
        features: [],
        floorAt: undefined,
      },
      {
        version: 164,
        languageKey: 0,
        strings: new Map([
          [1, "Wine Wars"],
          [2, "Other"],
        ]),
        keys: new Map(),
      },
    ).index.quests.map((quest) => [quest.id, quest.part]);
  const steps = new Map([
    [guid(1), 14],
    [guid(2), 13],
  ]);
  // The graph activates journal 2 one connection sooner.
  expect(partsOf(new Map(), steps)).toEqual([
    [guid(1), 2],
    [guid(2), 1],
    [guid(3), undefined],
  ]);
  // Journal 2 starts after journal 1's success, which outranks the activation step.
  const after = new Map([[guid(2), { clues: [], after: [{ quest: guid(1), block }] }]]);
  expect(partsOf(after, steps)).toEqual([
    [guid(1), 1],
    [guid(2), 2],
    [guid(3), undefined],
  ]);
});
