import { Schema } from "effect";
import { expect, test } from "vitest";
import { RegionId } from "../../src/data/schema.ts";
import {
  ICON_TWIPS,
  PIN_OUTLINE,
  collectibleSymbols,
} from "../../tools/extract/collectible-symbols.ts";
import { PinSymbol } from "../../tools/extract/model.ts";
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

test("the collectibles and the Gwent player are white vector symbols in the pins' outline", () => {
  const coverage = createCoverage();
  const found = collectibleSymbols(
    { symbols: [], skipped: [], bitmaps: new Map() },
    new Set(["HollowTree", "Beehive", "GwentPlayer"]),
    coverage,
  );
  expect(found.symbols.map(({ id }) => id)).toEqual(["HollowTree", "Beehive", "GwentPlayer"]);
  expect(found.bitmaps.size).toBe(0);
  for (const symbol of found.symbols) {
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
  // A corpse needs the movie's EnemyDead frame, which this set lacks.
  expect(coverage.build("0.0.0.1").unresolved).toEqual([
    {
      kind: "pin-symbol",
      reference: "Corpse",
      reason: "the movie has no EnemyDead frame; drawn as a badge",
    },
  ]);
});

test("a corpse is the game's EnemyDead cross, outlined and filled white like the other pins", () => {
  const cross = "M-101 100L-1 0L-101 -100M99 -100L-1 0L99 100";
  const enemyDead = Schema.decodeSync(PinSymbol)({
    id: "EnemyDead",
    frame: 3,
    viewBox: [-155, -155, 320, 320],
    layers: [
      {
        _tag: "Stroke",
        d: cross,
        paint: { colour: "#000000" },
        width: 20,
        cap: "round",
        join: "round",
      },
    ],
  });
  const found = collectibleSymbols(
    { symbols: [enemyDead], skipped: [], bitmaps: new Map() },
    new Set(),
    createCoverage(),
  );
  const corpse = found.symbols.find(({ id }) => id === "Corpse");
  expect(corpse?.frame).toBe(3);
  expect(
    corpse?.layers.map((layer) =>
      layer._tag === "Stroke" ? [layer.d, layer.paint.colour, layer.width] : [],
    ),
  ).toEqual([
    [cross, PIN_OUTLINE, 50],
    [cross, "#ffffff", 30],
  ]);
  expect(corpse?.viewBox).toEqual([-126, -125, 250, 250]);
});
