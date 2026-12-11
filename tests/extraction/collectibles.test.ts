import { Schema } from "effect";
import { expect, test } from "vitest";
import { RegionId } from "../../src/data/schema.ts";
import { ICON_TWIPS, collectibleSymbols } from "../../tools/extract/collectible-symbols.ts";
import { PIN_OUTLINE } from "../../tools/extract/white-pin.ts";
import {
  createCollectibleCollector,
  hiddenAtStart,
  hiddenLayerGroups,
} from "../../tools/extract/collectibles.ts";
import { openGame } from "../../tools/extract/game.ts";
import { scanLayers } from "../../tools/extract/layers.ts";
import { createCoverage } from "../../tools/extract/report.ts";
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

test("the collectibles, the Gwent player and the corpse are white vector symbols in the pins' outline", () => {
  const found = collectibleSymbols(new Set(["HollowTree", "Beehive", "GwentPlayer"]));
  expect(found.map(({ id }) => id)).toEqual(["HollowTree", "Beehive", "GwentPlayer", "Corpse"]);
  for (const symbol of found) {
    const paints = new Set(
      symbol.layers.map((layer) => layer._tag + " " + ("paint" in layer ? layer.paint.colour : "")),
    );
    expect(paints).toContain("Fill #ffffff");
    expect(paints).toContain(`Stroke ${PIN_OUTLINE}`);
    expect([...paints].every((paint) => /^(Fill|Stroke) #(ffffff|343433)$/u.test(paint))).toBe(
      true,
    );
    const [x, y, width, height] = symbol.viewBox;
    expect(Math.max(width, height)).toBeLessThanOrEqual(ICON_TWIPS);
    expect(x + width / 2).toBeCloseTo(0, -1);
    expect(y + height / 2).toBeCloseTo(0, -1);
  }
});

test("a corpse is a skull whatever the movie holds, and a region's pin types add nothing to it", () => {
  const [corpse] = collectibleSymbols(new Set());
  expect(corpse?.id).toBe("Corpse");
  const paints = corpse?.layers.map((layer) => ("paint" in layer ? layer.paint.colour : ""));
  // The cranium and jaw in white under the outline, then the sockets, nose and two tooth gaps.
  expect(paints?.slice(0, 2)).toEqual(["#ffffff", PIN_OUTLINE]);
  expect(paints?.slice(2)).toEqual(Array(5).fill(PIN_OUTLINE));
  expect(corpse?.viewBox).toEqual([-117, -133, 234, 272]);
});
