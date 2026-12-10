import { join } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { type CoverageReport, QuestIndex } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import { questCode, readStartMarkers, type StartScan } from "../../tools/extract/quest-starts.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { dynamicMappin, param, scriptBlock } from "../../tools/fixtures/quests.ts";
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
      location: {
        _tag: "Point",
        tag: "fq_gate",
        position: { x: 140, y: -120, z: 4 },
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
