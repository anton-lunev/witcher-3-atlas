import { Schema } from "effect";
import { expect, test } from "vitest";
import { RegionId } from "../../src/data/schema.ts";
import { HONEYCOMB_ICON, collectibleSymbols } from "../../tools/extract/collectible-symbols.ts";
import {
  createCollectibleCollector,
  hiddenAtStart,
  hiddenLayerGroups,
} from "../../tools/extract/collectibles.ts";
import { openGame } from "../../tools/extract/game.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import { createCoverage } from "../../tools/extract/report.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { fixtureGame, gameWith, sourceRow, text } from "./helpers.ts";

const region = Schema.decodeSync(RegionId)("fixture-land");

test("a world's table hides its own folders, and an add-on's table hides folders of its own levels and of the base world", () => {
  const game = gameWith({
    "levels/novigrad/novigrad_lg.csv": text("LayerGroupPath\r\nworld\\Quests\\Q1\r\n\r\n"),
    "dlc/ep1/levels/novigrad_lg.csv": text(
      "LayerGroupPath\nworld\\dlc\\ep1\\quests\\q2\nworld\\quests\\q3\n",
    ),
    "dlc/bob/data/levels/bob/bob_lg.csv": text("LayerGroupPath\nworld\\background\\bcg\n"),
  });
  const hidden = hiddenLayerGroups(game);
  expect(hidden).toEqual([
    "dlc/bob/data/levels/bob/background/bcg/",
    "dlc/ep1/levels/novigrad/quests/q2/",
    "levels/novigrad/quests/q1/",
    "levels/novigrad/quests/q3/",
  ]);
  expect(hiddenAtStart("levels/novigrad/Quests/Q1/hives.w2l", hidden)).toBe(true);
  expect(hiddenAtStart("levels/novigrad/quests/q10/hives.w2l", hidden)).toBe(false);
});

test("the hollow tree, the two hives and nothing else are kept, once each and outside hidden groups", () => {
  const game = openGame(fixtureGame());
  try {
    const collector = createCollectibleCollector(game, hiddenLayerGroups(game));
    scanLayers(game, ["fixture_land"], [collector.visitor]);
    expect(
      collector
        .features()
        .map(({ pinType, sourceTag, position, source }) => [
          pinType,
          sourceTag.slice(-1),
          position,
          source.recordIndex,
        ]),
    ).toEqual([
      ["HollowTree", "1", { x: 40, y: 20, z: 1 }, 1],
      ["Beehive", "2", { x: -30, y: 60, z: 4 }, 3],
      ["Beehive", "4", { x: -36, y: 66, z: 0 }, 4],
    ]);
    const coverage = createCoverage();
    collector.report(coverage, region);
    const report = coverage.build("0.0.0.1");
    expect(sourceRow(report, "collectibles-Beehive", "fixture-land")).toEqual({
      family: "collectibles-Beehive",
      region: "fixture-land",
      found: 5,
      emitted: 2,
      skipped: [
        { reason: "layer group hidden at start", count: 1 },
        { reason: "repeats an object of the same GUID", count: 1 },
        { reason: "within 0.2 m of an object of the same type", count: 1 },
      ],
    });
    expect(sourceRow(report, "collectibles-HollowTree", "fixture-land")).toMatchObject({
      found: 1,
      emitted: 1,
    });
  } finally {
    game.close();
  }
});

test("a collectible whose source the game lacks is reported and gets no symbol", () => {
  const game = openGame(fixtureGame());
  const textures = openTextureCache(game.textureCache);
  try {
    const coverage = createCoverage();
    const found = collectibleSymbols(
      { symbols: [], skipped: [], bitmaps: new Map() },
      { ...textures, find: () => undefined },
      new Set(["HollowTree", "Beehive"]),
      coverage,
    );
    expect(found.symbols).toEqual([]);
    expect(coverage.build("0.0.0.1").unresolved).toEqual([
      {
        kind: "pin-symbol",
        reference: "Beehive",
        reason: `${HONEYCOMB_ICON} is not in the texture cache; drawn as a badge`,
      },
      {
        kind: "pin-symbol",
        reference: "HollowTree",
        reason: "the movie has no Container frame; drawn as a badge",
      },
    ]);
    const icon = collectibleSymbols(
      { symbols: [], skipped: [], bitmaps: new Map() },
      textures,
      new Set(["Beehive"]),
      createCoverage(),
    );
    expect(icon.symbols.map(({ id, viewBox }) => [id, viewBox])).toEqual([
      ["Beehive", [-160, -160, 320, 320]],
    ]);
    expect([...icon.bitmaps.values()].map(({ width, height }) => [width, height])).toEqual([
      [64, 64],
    ]);
  } finally {
    textures.close();
    game.close();
  }
});
