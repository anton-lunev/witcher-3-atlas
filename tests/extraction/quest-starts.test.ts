import { join } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { type CoverageReport, QuestIndex } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import {
  type GraphPlace,
  nextPlaces,
  placeId,
  previousPlaces,
  readQuestGraphs,
} from "../../tools/extract/quest-graph.ts";
import {
  preferBooks,
  questCode,
  readStartMarkers,
  readObjectiveSteps,
  readStartWalks,
  type StartScan,
} from "../../tools/extract/quest-starts.ts";
import { runExtract } from "../../tools/extract/run.ts";
import {
  connections,
  dynamicMappin,
  journalBlock,
  journalPath,
  param,
  scriptBlock,
} from "../../tools/fixtures/quests.ts";
import { type FixtureChunk, prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { corruptInput, emptyDir, fixtureGame, gameWith, loadAtlas, readJson } from "./helpers.ts";

const Q1 = "A0000000-00000000-00000000-00000001";
const Q2 = "A0000000-00000000-00000000-00000002";
const GRAPH = "gameplay/quests/fixture_errand.w2phase";
const CONTRACT = "gameplay/quests/fixture_contract.w2phase";

let scan: StartScan;
let quests: QuestIndex;
let coverage: CoverageReport;
beforeAll(async () => {
  const gameRoot = fixtureGame();
  const game = openGame(gameRoot);
  scan = readStartMarkers(game, new Set([Q1, Q2]));
  game.close();
  const out = emptyDir();
  await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  const { manifest, regionDir, coverage: report } = loadAtlas(out, "fixture-land");
  quests = Schema.decodeUnknownSync(QuestIndex)(readJson(join(regionDir, manifest.files.quests!)));
  coverage = report;
}, 120_000);

test("a marker belongs to the quest its nearest graph refers to, looking outward", () => {
  expect(scan.markers).toEqual([
    {
      quest: Q1,
      marker: "notice-board",
      tag: "fq_board",
      bundle: "startup.bundle",
      depotPath: GRAPH,
      chunk: 5,
    },
    {
      quest: Q1,
      marker: "quest-available",
      tag: "fq_roaster",
      pin: "QuestAvailable",
      bundle: "startup.bundle",
      depotPath: GRAPH,
      chunk: 10,
    },
    {
      quest: Q1,
      marker: "notice-board",
      tag: "fq_board",
      bundle: "startup.bundle",
      depotPath: GRAPH,
      chunk: 12,
    },
    {
      quest: Q1,
      marker: "quest-available",
      tag: "fq_ferry",
      pin: "QuestAvailable",
      bundle: "startup.bundle",
      depotPath: "gameplay/quests/fixture_played.w2phase",
      chunk: 2,
      attribution: "playing-graph",
    },
  ]);
});

test("fluff errands, disabled pins and other pin types are not markers", () => {
  expect(scan.markers.map((marker) => marker.chunk)).not.toContain(6);
  expect(scan.markers.map((marker) => marker.chunk)).not.toContain(7);
  expect(scan.markers.map((marker) => marker.chunk)).not.toContain(11);
});

test("a marker under a graph that names two quests, or none, is reported and not guessed", () => {
  expect(scan.unattributed).toEqual([
    {
      depotPath: "gameplay/quests/fixture_loose.w2quest",
      chunk: 2,
      tag: "fq_miller",
      reason: "no-journal-reference",
    },
    {
      depotPath: "gameplay/quests/fixture_shared.w2phase",
      chunk: 6,
      tag: "fq_orchard",
      reason: "ambiguous",
    },
  ]);
});

test("a quest's starts are resolved like pins, once per marker and tag", () => {
  expect(quests.quests.find((quest) => quest.id === Q1)!.starts).toEqual([
    {
      marker: "notice-board",
      graph: { bundle: "startup.bundle", depotPath: GRAPH, index: 5 },
      location: {
        _tag: "Point",
        tag: "fq_board",
        position: { x: 60, y: -60, z: 5 },
        featureId: "fixture-land/NoticeBoard/fixture_quest_board",
        evidence: {
          join: "layer-entity",
          bundle: "startup.bundle",
          depotPath: "levels/fixture_land/quests/fixture_errand.w2l",
          index: 1,
        },
      },
    },
    {
      marker: "quest-available",
      pin: "QuestAvailable",
      graph: { bundle: "startup.bundle", depotPath: GRAPH, index: 10 },
      location: {
        _tag: "Point",
        tag: "fq_roaster",
        position: { x: 95, y: -125, z: 4 },
        evidence: {
          join: "community-phase",
          bundle: "startup.bundle",
          depotPath: "gameplay/community/fixture_roaster.w2comm",
          index: 0,
        },
      },
      phase: {
        name: "fq_at_mill",
        rule: "graph-setter",
        setter: { bundle: "startup.bundle", depotPath: GRAPH, index: 14 },
      },
    },
    ...[8, 7].map((index) => ({
      marker: "quest-available",
      pin: "QuestAvailable",
      attribution: "playing-graph",
      graph: {
        bundle: "startup.bundle",
        depotPath: "gameplay/quests/fixture_played.w2phase",
        index: 2,
      },
      location: {
        _tag: "Point",
        tag: "fq_ferry",
        position: index === 8 ? { x: 70, y: -180, z: 2 } : { x: 75, y: -185, z: 2 },
        evidence: {
          join: "layer-entity",
          bundle: "startup.bundle",
          depotPath: "levels/fixture_land/quests/fixture_errand.w2l",
          index,
        },
      },
    })),
  ]);
});

test("a trigger area starts a quest only when the player enters or is inside it, and a note only when held", () => {
  const game = openGame(fixtureGame());
  const walks = readStartWalks(readQuestGraphs(game), new Set([Q1, Q2]));
  game.close();
  expect(walks.get(Q2)?.clues.map((clue) => [clue.kind, clue.block.chunk])).toEqual([
    ["readable", 5],
    ["trigger-area", 5],
    ["conversation", 8],
  ]);
});

test("a quest with no marker starts where the walk back from its first entry finds a clue", () => {
  const contract = { bundle: "startup.bundle", depotPath: CONTRACT, index: 5 };
  const errandLayer = "levels/fixture_land/quests/fixture_errand.w2l";
  const quest = quests.quests.find((quest) => quest.id === Q2)!;
  expect(quest.starts).toEqual([
    {
      marker: "readable",
      graph: contract,
      location: {
        _tag: "Point",
        tag: "Fixture Map",
        position: { x: -100, y: -149, z: 24 },
        floorId: "B0000000-00000000-00000000-00000001.E0000000-00000000-00000000-00000003",
        evidence: {
          join: "container",
          bundle: "startup.bundle",
          depotPath: "levels/fixture_land/quest_states/fixture_after/relic.w2l",
          index: 1,
        },
      },
    },
    ...[
      ["levels/fixture_land/gameplay/loot/loot_fixture.w2l", 5, { x: 60, y: -40, z: 2 }],
      ["levels/fixture_land/gameplay/loot/loot_fixture.w2l", 7, { x: 120, y: 40, z: 0 }],
      ["levels/fixture_land/quests/fixture_errand/props.w2l", 1, { x: 150, y: -60, z: 3 }],
      ["levels/fixture_land/quests/fixture_errand/props.w2l", 2, { x: 154, y: -60, z: 3 }],
    ].map(([depotPath, index, position]) => ({
      marker: "readable",
      graph: contract,
      location: {
        _tag: "Point",
        tag: "Fixture Map",
        position,
        evidence: { join: "container", bundle: "startup.bundle", depotPath, index },
      },
    })),
    {
      marker: "trigger-area",
      graph: contract,
      // The circle round the gate's trigger area, not the entity's own point.
      location: {
        _tag: "SearchArea",
        tag: "fq_gate",
        centre: { x: 141, y: -120, z: 4 },
        radius: 5,
        evidence: {
          join: "layer-entity",
          bundle: "startup.bundle",
          depotPath: errandLayer,
          index: 12,
        },
      },
    },
    {
      marker: "conversation",
      graph: { ...contract, index: 8 },
      location: {
        _tag: "Point",
        tag: "fq_miller",
        position: { x: 90, y: -120, z: 4 },
        evidence: {
          join: "layer-entity",
          bundle: "startup.bundle",
          depotPath: errandLayer,
          index: 3,
        },
      },
    },
  ]);
  expect(quest.after).toEqual([{ quest: Q1, titleStringId: "9000400" }]);
  expect(quests.quests.find((quest) => quest.id === Q1)!.after).toBeUndefined();
});

test("the coverage report counts markers and lists the ones left out", () => {
  expect(coverage.sources.filter((source) => source.family === "quest-starts")).toEqual([
    {
      family: "quest-starts",
      found: 6,
      emitted: 4,
      skipped: [
        { reason: "ambiguous", count: 1 },
        { reason: "no-journal-reference", count: 1 },
      ],
    },
  ]);
  expect(coverage.sources.filter((source) => source.family === "quest-starts-placed")).toEqual([
    { family: "quest-starts-placed", found: 2, emitted: 2, skipped: [] },
    { family: "quest-starts-placed", region: "fixture-land", found: 2, emitted: 2, skipped: [] },
  ]);
  expect(coverage.unresolved.filter((entry) => entry.kind === "quest-start")).toEqual([
    {
      kind: "quest-start",
      reference: "gameplay/quests/fixture_loose.w2quest#2",
      reason: "no-journal-reference",
    },
    {
      kind: "quest-start",
      reference: "gameplay/quests/fixture_shared.w2phase#6",
      reason: "ambiguous",
    },
  ]);
});

/** The start scan of a game that holds one quest graph of `chunks`, `gameplay/quests/probe.w2phase`. */
const scanOf = (chunks: ReadonlyArray<FixtureChunk>): StartScan =>
  readStartMarkers(
    gameWith({ "gameplay/quests/probe.w2phase": writeResource({ chunks }) }),
    new Set([Q1]),
  );

/** A graph that refers to quest 1 at chunks 2 and 3, then `blocks` as its children from chunk 4 on. */
const questOneGraph = (blocks: ReadonlyArray<FixtureChunk>): ReadonlyArray<FixtureChunk> => [
  { className: "CQuestPhase", properties: [] },
  { className: "CQuestGraph", parent: 0, properties: [] },
  {
    className: "CJournalQuestBlock",
    parent: 1,
    properties: [prop("questEntry", "ptr:CJournalPath", { chunk: 3 })],
  },
  { className: "CJournalPath", parent: 2, properties: [prop("guid", "CGUID", Q1)] },
  ...blocks,
];

test("a quest code is the prefix of a tag or file name that names one quest", () => {
  expect(
    [
      "sq306_noticeboard",
      "mq1028_muggs.w2phase",
      "Q104_letter",
      "mh105",
      "sq30601_x",
      "q10_x",
      "kid",
    ].map(questCode),
  ).toEqual(["sq306", "mq1028", "q104", "mh105", undefined, undefined, undefined]);
});

test("a marker no graph names goes to the one quest whose code its tag starts with", () => {
  const game = gameWith({
    "gameplay/quests/probe.w2phase": writeResource({
      chunks: [
        { className: "CQuestPhase", properties: [] },
        { className: "CQuestGraph", parent: 0, properties: [] },
        dynamicMappin(1, "sq306_board", true, "EDM_QuestAvailable"),
        dynamicMappin(1, "mq1000_board", true, "EDM_QuestAvailable"),
      ],
    }),
  });
  const codes = new Map([
    [Q1, ["sq306"]],
    [Q2, ["mq1000", "sq306"]],
  ]);
  expect(readStartMarkers(game, new Set([Q1, Q2]), undefined, codes)).toEqual({
    markers: [
      {
        quest: Q2,
        marker: "quest-available",
        tag: "mq1000_board",
        pin: "QuestAvailable",
        bundle: "world.bundle",
        depotPath: "gameplay/quests/probe.w2phase",
        chunk: 3,
        attribution: "quest-code",
      },
    ],
    unattributed: [
      {
        depotPath: "gameplay/quests/probe.w2phase",
        chunk: 2,
        tag: "sq306_board",
        reason: "no-journal-reference",
      },
    ],
  });
});

const Q3 = "A0000000-00000000-00000000-00000003";
const Q4 = "A0000000-00000000-00000000-00000004";

/**
 * The predecessors of quest 2 in a game where `outer.w2phase` leads the successes of quests 3
 * (into the phase block's `In`) and 4 (into its `Cut`) to a phase block that plays
 * `inner.w2phase` (`inner`, from chunk 2 on, input block at 2 and output block at 3), and the
 * phase block links straight on to quest 2's activation as well.
 */
const predecessorsOf = (inner: ReadonlyArray<FixtureChunk>): ReadonlyArray<string> => {
  const outer = writeResource({
    imports: [{ path: "gameplay/quests/inner.w2phase", className: "CQuestPhase", flags: 0 }],
    chunks: [
      { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
      { className: "CQuestGraph", parent: 0, properties: [] },
      {
        ...journalBlock(1, 3),
        properties: [...journalBlock(1, 3).properties, connections([[6, "In"]])],
      },
      journalPath(2, Q3),
      {
        ...journalBlock(1, 5),
        properties: [...journalBlock(1, 5).properties, connections([[6, "Cut"]])],
      },
      journalPath(4, Q4),
      {
        className: "CQuestPhaseBlock",
        parent: 1,
        properties: [
          prop("phase", "soft:CQuestPhase", { import: 0 }),
          connections([[7, "Activate"]]),
        ],
      },
      journalBlock(1, 8),
      journalPath(7, Q2),
      {
        className: "CQuestFactsDBChangingBlock",
        parent: 1,
        properties: [
          connections([
            [2, "Success"],
            [4, "Success"],
          ]),
        ],
      },
    ],
  });
  const game = gameWith({
    "gameplay/quests/outer.w2phase": outer,
    "gameplay/quests/inner.w2phase": writeResource({
      chunks: [
        { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
        { className: "CQuestGraph", parent: 0, properties: [] },
        ...inner,
      ],
    }),
  });
  const walks = readStartWalks(readQuestGraphs(game), new Set([Q1, Q2, Q3, Q4]));
  return (walks.get(Q2)?.after ?? []).map(({ quest }) => quest);
};

test("a phase block's successors are reached only through the graph it plays", () => {
  // The played graph succeeds quest 1 between its input and output blocks.
  expect(
    predecessorsOf([
      {
        className: "CQuestPhaseInputBlock",
        parent: 1,
        properties: [connections([[4, "Success"]])],
      },
      { className: "CQuestPhaseOutputBlock", parent: 1, properties: [] },
      {
        ...journalBlock(1, 5),
        properties: [...journalBlock(1, 5).properties, connections([[3, "In"]])],
      },
      journalPath(4, Q1),
    ]),
  ).toEqual([Q1]);
});

test("a link into a phase block reaches only the played graph's input of that socket", () => {
  // Quest 4's success leads into the phase block's `Cut`, which no input block stands for.
  expect(
    predecessorsOf([
      { className: "CQuestPhaseInputBlock", parent: 1, properties: [connections([[3, "In"]])] },
      { className: "CQuestPhaseOutputBlock", parent: 1, properties: [] },
    ]),
  ).toEqual([Q3]);
});

test("a graph several phase blocks play returns only to the block that entered it", () => {
  const SHARED = "gameplay/quests/shared.w2phase";
  // Chunk 2 leads into the phase block at 3, which plays the shared graph and leads on to 4.
  const caller = writeResource({
    imports: [{ path: SHARED, className: "CQuestPhase", flags: 0 }],
    chunks: [
      { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
      { className: "CQuestGraph", parent: 0, properties: [] },
      { className: "CQuestPhaseInputBlock", parent: 1, properties: [connections([[3, "In"]])] },
      {
        className: "CQuestPhaseBlock",
        parent: 1,
        properties: [prop("phase", "soft:CQuestPhase", { import: 0 }), connections([[4, "In"]])],
      },
      { className: "CQuestPhaseOutputBlock", parent: 1, properties: [] },
    ],
  });
  const graphs = readQuestGraphs(
    gameWith({
      "gameplay/quests/first.w2phase": caller,
      "gameplay/quests/second.w2phase": caller,
      [SHARED]: writeResource({
        chunks: [
          {
            className: "CQuestPhase",
            properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })],
          },
          { className: "CQuestGraph", parent: 0, properties: [] },
          { className: "CQuestPhaseInputBlock", parent: 1, properties: [connections([[3, "In"]])] },
          { className: "CQuestPhaseOutputBlock", parent: 1, properties: [] },
        ],
      }),
    }),
  );
  const reached = (
    from: string,
    step: (place: GraphPlace) => ReadonlyArray<GraphPlace>,
  ): ReadonlyArray<string> => {
    const seen = new Map<string, string>([[from, from]]);
    for (
      let frontier: ReadonlyArray<GraphPlace> = [{ key: from, callers: [] }];
      frontier.length > 0;
    ) {
      const next = frontier.flatMap(step).filter((place) => !seen.has(placeId(place)));
      for (const place of next) seen.set(placeId(place), place.key);
      frontier = next;
    }
    return [...new Set(seen.values())].toSorted();
  };
  // Each caller's input reaches its own output through the shared graph, and never the other caller's.
  expect(reached("gameplay/quests/first.w2phase#2", (place) => nextPlaces(graphs, place))).toEqual([
    "gameplay/quests/first.w2phase#2",
    "gameplay/quests/first.w2phase#3",
    "gameplay/quests/first.w2phase#4",
    `${SHARED}#2`,
    `${SHARED}#3`,
  ]);
  expect(
    reached("gameplay/quests/second.w2phase#4", (place) => previousPlaces(graphs, place)),
  ).toEqual([
    "gameplay/quests/second.w2phase#2",
    "gameplay/quests/second.w2phase#4",
    `${SHARED}#2`,
    `${SHARED}#3`,
  ]);
});

/** A graph file that plays `SHARED_PHASE`, with `chunks` after its phase and graph. */
const SHARED_PHASE = "gameplay/quests/shared.w2phase";
const playing = (chunks: ReadonlyArray<FixtureChunk>) =>
  writeResource({
    imports: [{ path: SHARED_PHASE, className: "CQuestPhase", flags: 0 }],
    chunks: [
      { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
      { className: "CQuestGraph", parent: 0, properties: [] },
      ...chunks,
    ],
  });
const playsShared = (next: number, socket: string): FixtureChunk => ({
  className: "CQuestPhaseBlock",
  parent: 1,
  properties: [prop("phase", "soft:CQuestPhase", { import: 0 }), connections([[next, socket]])],
});
const sharedPhase = writeResource({
  chunks: [
    { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    { className: "CQuestPhaseInputBlock", parent: 1, properties: [connections([[3, "In"]])] },
    { className: "CQuestPhaseOutputBlock", parent: 1, properties: [] },
  ],
});

test("a walk back through a shared graph finds only the quest before its own caller", () => {
  // Quest 3 succeeds before one caller, which then activates quest 2; quest 4 before the other.
  const succeeded = (quest: string, after: FixtureChunk): ReadonlyArray<FixtureChunk> => [
    {
      ...journalBlock(1, 3),
      properties: [...journalBlock(1, 3).properties, connections([[4, "In"]])],
    },
    journalPath(2, quest),
    after,
  ];
  const game = gameWith({
    "gameplay/quests/first.w2phase": playing([
      ...succeeded(Q3, playsShared(5, "Activate")),
      journalBlock(1, 6),
      journalPath(5, Q2),
      {
        className: "CQuestFactsDBChangingBlock",
        parent: 1,
        properties: [connections([[2, "Success"]])],
      },
    ]),
    "gameplay/quests/second.w2phase": playing([
      ...succeeded(Q4, playsShared(5, "In")),
      { className: "CQuestPhaseOutputBlock", parent: 1, properties: [] },
      {
        className: "CQuestFactsDBChangingBlock",
        parent: 1,
        properties: [connections([[2, "Success"]])],
      },
    ]),
    [SHARED_PHASE]: sharedPhase,
  });
  const walks = readStartWalks(readQuestGraphs(game), new Set([Q2, Q3, Q4]));
  expect(walks.get(Q2)?.after.map(({ quest }) => quest)).toEqual([Q3]);
});

test("objectives after a second play of a shared graph come after those before it", () => {
  const ENTRY_A = "A0000000-00000000-00000000-0000000A";
  const ENTRY_B = "A0000000-00000000-00000000-0000000B";
  const game = gameWith({
    "gameplay/quests/home.w2phase": playing([
      { className: "CQuestPhaseInputBlock", parent: 1, properties: [connections([[3, "In"]])] },
      playsShared(4, "Activate"),
      {
        ...journalBlock(1, 5),
        properties: [...journalBlock(1, 5).properties, connections([[7, "In"]])],
      },
      journalPath(4, Q2, 6),
      journalPath(5, ENTRY_A),
      playsShared(8, "Activate"),
      journalBlock(1, 9),
      journalPath(8, Q2, 10),
      journalPath(9, ENTRY_B),
    ]),
    [SHARED_PHASE]: sharedPhase,
  });
  const steps = readObjectiveSteps(readQuestGraphs(game), new Set([Q2])).get(Q2);
  expect(steps?.get(ENTRY_A)).toBe(3);
  expect(steps?.get(ENTRY_B)).toBe(6);
});

test("a clue between a quest and the quest before it hides neither", () => {
  // Quest 3's success leads to a wait for the player at a gate, which activates quest 2.
  const game = gameWith({
    "gameplay/quests/probe.w2phase": writeResource({
      chunks: [
        { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
        { className: "CQuestGraph", parent: 0, properties: [] },
        {
          className: "CQuestFactsDBChangingBlock",
          parent: 1,
          properties: [connections([[3, "Success"]])],
        },
        {
          ...journalBlock(1, 4),
          properties: [...journalBlock(1, 4).properties, connections([[5, "In"]])],
        },
        journalPath(3, Q3),
        {
          className: "CQuestPauseConditionBlock",
          parent: 1,
          properties: [
            connections([[7, "Activate"]]),
            prop("conditions", "array:2,0,ptr:IQuestCondition", [{ chunk: 6 }]),
          ],
        },
        {
          className: "CQuestEnterTriggerCondition",
          parent: 5,
          properties: [prop("triggerTag", "CName", "fq_gate")],
        },
        journalBlock(1, 8),
        journalPath(7, Q2),
      ],
    }),
  });
  const walk = readStartWalks(readQuestGraphs(game), new Set([Q2, Q3])).get(Q2);
  expect([walk?.clues.map((clue) => clue.kind), walk?.after.map(({ quest }) => quest)]).toEqual([
    ["trigger-area"],
    [Q3],
  ]);
});

// A type index of 0 and a size of 4: the empty variant, which the writer has no kind for.
const EMPTY_VARIANT = { raw: Uint8Array.of(0, 0, 4, 0, 0, 0) };

test("a parameter stored as an empty variant, or not stored, counts as not stored", () => {
  const scan = scanOf(
    questOneGraph([
      // `type` empty: a marker, as when `type` is not stored.
      scriptBlock(1, "EnableDynamicMappin", [
        param("tag", "CName", "fq_empty_type"),
        param("enable", "Bool", true),
        { struct: [prop("name", "CName", "type"), prop("value", "CVariant", EMPTY_VARIANT)] },
      ]),
      // `type` not stored: a marker.
      scriptBlock(1, "EnableDynamicMappin", [
        param("tag", "CName", "fq_no_type"),
        param("enable", "Bool", true),
      ]),
      // `enable` empty: not a marker, as when `enable` is not stored.
      scriptBlock(1, "EnableDynamicMappin", [
        param("tag", "CName", "fq_empty_enable"),
        { struct: [prop("name", "CName", "enable"), prop("value", "CVariant", EMPTY_VARIANT)] },
        param("type", "EDM_MappinType", "EDM_QuestAvailable"),
      ]),
    ]),
  );
  expect(scan.markers.map((marker) => [marker.chunk, marker.tag])).toEqual([
    [4, "fq_empty_type"],
    [5, "fq_no_type"],
  ]);
  expect(scan.unattributed).toEqual([]);
});

test("a reference property that holds no handle to a journal path is no reference and no error", () => {
  const scan = scanOf([
    { className: "CQuestPhase", properties: [] },
    { className: "CQuestGraph", parent: 0, properties: [] },
    {
      className: "CFixtureCondition",
      parent: 1,
      properties: [
        prop("entry", "CName", "fixture_entry"),
        prop("mappinEntry", "ptr:CQuestGraph", { chunk: 1 }),
      ],
    },
    dynamicMappin(1, "fq_alone", true, "EDM_QuestAvailable"),
  ]);
  expect(scan).toEqual({
    markers: [],
    unattributed: [
      {
        depotPath: "gameplay/quests/probe.w2phase",
        chunk: 3,
        tag: "fq_alone",
        reason: "no-journal-reference",
      },
    ],
  });
});

test("a loop of parents is corrupt input that names the file and the chunk", () => {
  const error = corruptInput(() =>
    scanOf([
      { className: "CQuestPhase", properties: [] },
      { className: "CQuestGraph", parent: 2, properties: [] },
      { className: "CQuestPhaseBlock", parent: 1, properties: [] },
      dynamicMappin(1, "fq_loop", true, "EDM_QuestAvailable"),
    ]),
  );
  expect([error.file, error.reason]).toEqual([
    "gameplay/quests/probe.w2phase",
    "chunk 3: the parents of the chunk loop at chunk 1",
  ]);
});

test("a book read and an item held at the same distance are both clues; the book wins where it is placed", () => {
  // Two waits lead to quest 2's activation: one for a note read, one for a key held.
  const waitFor = (condition: number): FixtureChunk => ({
    className: "CQuestPauseConditionBlock",
    parent: 1,
    properties: [
      connections([[7, "Activate"]]),
      prop("conditions", "array:2,0,ptr:IQuestCondition", [{ chunk: condition }]),
    ],
  });
  const game = gameWith({
    "gameplay/quests/probe.w2phase": writeResource({
      chunks: [
        { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
        { className: "CQuestGraph", parent: 0, properties: [] },
        waitFor(3),
        {
          className: "W3QuestCond_BookHasBeenRead",
          parent: 2,
          properties: [prop("bookName", "CName", "fq_note")],
        },
        waitFor(5),
        {
          className: "CQuestActorCondition",
          parent: 4,
          properties: [
            prop("actorTag", "CName", "PLAYER"),
            prop("checkType", "ptr:IActorConditionType", { chunk: 6 }),
          ],
        },
        { className: "CQCHasItem", parent: 5, properties: [prop("item", "CName", "fq_key")] },
        journalBlock(1, 8),
        journalPath(7, Q2),
      ],
    }),
  });
  const clues = readStartWalks(readQuestGraphs(game), new Set([Q2])).get(Q2)?.clues ?? [];
  const readables = (placed: (item: string) => boolean) =>
    preferBooks(clues, placed).flatMap((clue) =>
      clue.kind === "readable" ? [`${clue.from}:${clue.item}`] : [],
    );
  expect(readables(() => true)).toEqual(["book:fq_note"]);
  // No container holds the note, so the key's chests stay the start.
  expect(readables((item) => item === "fq_key")).toEqual(["book:fq_note", "item:fq_key"]);
});

/**
 * A game where `player` plays `gameplay/quests/played.w2phase`, which holds a quest-available
 * marker and names no quest, and `player` names quest 1 at its top.
 */
const playedGame = (player: string) =>
  gameWith({
    [player]: writeResource({
      imports: [{ path: "gameplay/quests/played.w2phase", className: "CQuestPhase", flags: 0 }],
      chunks: [
        ...questOneGraph([
          {
            className: "CQuestPhaseBlock",
            parent: 1,
            properties: [prop("phase", "soft:CQuestPhase", { import: 0 })],
          },
        ]),
      ],
    }),
    "gameplay/quests/played.w2phase": writeResource({
      chunks: [
        { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
        { className: "CQuestGraph", parent: 0, properties: [] },
        dynamicMappin(1, "fq_giver", true, "EDM_QuestAvailable"),
      ],
    }),
  });

test("a marker goes to the quest of the graph that plays its file only when that quest has an area", () => {
  const game = playedGame("gameplay/quests/chapter.w2quest");
  const attributed = (located: ReadonlySet<string>) =>
    readStartMarkers(game, new Set([Q1]), undefined, undefined, located).markers.map(
      ({ quest, attribution }) => [quest, attribution],
    );
  expect(attributed(new Set([Q1]))).toEqual([[Q1, "playing-graph"]]);
  // A chapter's umbrella journal stores no area.
  expect(attributed(new Set())).toEqual([]);
});

test("a test or review graph plays no file and gives no marker, unless a kept graph plays it", () => {
  for (const player of [
    "gameplay/quests/test/chapter.w2quest",
    "gameplay/quests/chapter_test.w2quest",
    "game/hub_definitions/chapter_review.w2quest",
  ]) {
    const game = playedGame(player);
    expect(readStartMarkers(game, new Set([Q1])).markers).toEqual([]);
    expect([...readQuestGraphs(game).files.keys()]).toEqual(["gameplay/quests/played.w2phase"]);
  }
  // A real chapter plays its chicken test phase, so both are kept.
  const chicken = gameWith({
    "gameplay/quests/chapter.w2phase": writeResource({
      imports: [
        { path: "gameplay/quests/chicken_test.w2phase", className: "CQuestPhase", flags: 0 },
      ],
      chunks: [
        ...questOneGraph([
          {
            className: "CQuestPhaseBlock",
            parent: 1,
            properties: [prop("phase", "soft:CQuestPhase", { import: 0 })],
          },
        ]),
      ],
    }),
    "gameplay/quests/chicken_test.w2phase": writeResource({
      chunks: [
        { className: "CQuestPhase", properties: [prop("graph", "ptr:CQuestGraph", { chunk: 1 })] },
        { className: "CQuestGraph", parent: 0, properties: [] },
      ],
    }),
  });
  expect([...readQuestGraphs(chicken).files.keys()].toSorted()).toEqual([
    "gameplay/quests/chapter.w2phase",
    "gameplay/quests/chicken_test.w2phase",
  ]);
});
