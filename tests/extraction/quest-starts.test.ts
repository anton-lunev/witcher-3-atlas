import { dirname, join } from "node:path";
import { Schema } from "effect";
import { beforeAll, expect, test } from "vitest";
import { CoverageReport, QuestIndex, RegionManifest } from "../../src/data/schema.ts";
import { openGame } from "../../tools/extract/game.ts";
import { readStartMarkers, type StartScan } from "../../tools/extract/quest-starts.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { emptyDir, fixtureGame, readJson } from "./helpers.ts";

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
  const entry = await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
  const manifestPath = join(
    out,
    entry.regions.find((region) => region.id === "fixture-land")!.manifest,
  );
  const manifest = Schema.decodeUnknownSync(RegionManifest)(readJson(manifestPath));
  quests = Schema.decodeUnknownSync(QuestIndex)(
    readJson(join(dirname(manifestPath), manifest.files.quests!)),
  );
  coverage = Schema.decodeUnknownSync(CoverageReport)(readJson(join(out, entry.coverage)));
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
