import { join } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { type CoverageReport, QuestIndex } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import { readStartMarkers, type StartScan } from "../../tools/extract/quest-starts.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { dynamicMappin, param, scriptBlock } from "../../tools/fixtures/quests.ts";
import { type FixtureChunk, prop, writeResource } from "../../tools/fixtures/write-resource.ts";
import { corruptInput, emptyDir, fixtureGame, gameWith, loadAtlas, readJson } from "./helpers.ts";

const Q1 = "A0000000-00000000-00000000-00000001";
const Q2 = "A0000000-00000000-00000000-00000002";
const GRAPH = "gameplay/quests/fixture_errand.w2phase";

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
    },
  ]);
  expect(quests.quests.find((quest) => quest.id === Q2)!.starts).toEqual([]);
});

test("the coverage report counts markers and lists the ones left out", () => {
  expect(coverage.sources.filter((source) => source.family === "quest-starts")).toEqual([
    {
      family: "quest-starts",
      found: 5,
      emitted: 3,
      skipped: [
        { reason: "ambiguous", count: 1 },
        { reason: "no-journal-reference", count: 1 },
      ],
    },
  ]);
  expect(coverage.unresolved.filter((entry) => entry.kind === "quest-start")).toEqual([
    { kind: "quest-start", reference: `${Q1}#fq_roaster`, reason: "mobile-no-position" },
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
