import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { UiElementsFile } from "../../src/data/schema.ts";
import {
  GWENT_CARD_PART_NAMES,
  UI_BITMAP_NAMES,
  UI_SYMBOL_NAMES,
} from "../../src/ui/ui-element-names.ts";
import { sliceAxis } from "../../tools/extract/pin-symbols.ts";
import { parseMovie } from "../../tools/extract/swf.ts";
import {
  UI_ELEMENTS,
  UI_MOVIES,
  type UiElementEntry,
  buildUiElements,
  uiElements,
} from "../../tools/extract/ui-elements.ts";
import { FIXTURE_PARTS } from "../../tools/fixtures/build.ts";
import { FIXTURE_UI_MOVIE, uiElementsPart } from "../../tools/fixtures/ui-elements.ts";
import { writeMovie } from "../../tools/fixtures/write-swf.ts";
import { readJson, sourceRow, withStageContext } from "./helpers.ts";

const RING = "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z";
const SQUARE = "M-50 -50L50 -50L50 50L-50 50L-50 -50Z";
const movie = parseMovie(writeMovie(FIXTURE_UI_MOVIE), 15, "overlay.redswf");
const movies = new Map([[UI_MOVIES.overlay, { movie, sources: { textures: new Map() } }]]);
const entry = (name: string, rest: Partial<UiElementEntry>): UiElementEntry => ({
  name,
  kind: "symbol",
  movie: "overlay",
  source: { className: "MC_TextInput" },
  size: [10, 10],
  ...rest,
});
const frameInput = entry("frameInput", {
  kind: "frame",
  keep: [/^mcBorder/],
  slice: 8,
  fill: false,
});

test("a frame keeps the placements under its path, and a text field is left out", () => {
  const result = uiElements(movies, [frameInput]);
  expect(result.frames).toEqual([
    {
      name: "frameInput",
      viewBox: [-100, -100, 200, 200],
      slice: 8,
      fill: false,
      layers: [{ _tag: "Fill", d: RING, paint: { colour: "#ffffff" } }],
    },
  ]);
  expect(result.missing).toEqual([]);
});

test("a translucent fill keeps its alpha, and withoutFill leaves it out", () => {
  const whole = uiElements(movies, [entry("inputWhole", {})]);
  expect(whole.symbols[0]?.layers).toEqual([
    { _tag: "Fill", d: SQUARE, paint: { colour: "#0e0d0c", alpha: 0.898 } },
    { _tag: "Fill", d: RING, paint: { colour: "#ffffff" } },
  ]);
  const framed = uiElements(movies, [entry("inputFramed", { withoutFill: "#0e0d0ce5" })]);
  expect(framed.symbols[0]?.layers).toEqual([
    { _tag: "Fill", d: RING, paint: { colour: "#ffffff" } },
  ]);
});

test("a root child is found by its path and drawn with the matrices above it", () => {
  const result = uiElements(movies, [
    entry("rootBorder", { source: { child: /^mcInput\/mcBorder$/ }, size: [5, 5] }),
  ]);
  expect(result.missing).toEqual([]);
  expect(result.symbols.map((symbol) => [symbol.name, symbol.viewBox])).toEqual([
    ["rootBorder", [-50, -50, 100, 100]],
  ]);
});

const SLICED_RING =
  "M-210 -100L210 -100L210 100L-210 100L-210 -100ZM150 -40L-150 -40L-150 40L150 40L150 -40Z";

test("a sprite with a scaling grid placed wider keeps its corners, and the grid takes the scale", () => {
  // The sprite draws 220 twips across (the square under the ring) with a grid of 80 round the
  // ring's hole; placed at twice the width, the 70 twips outside the grid stay 70 and the hole
  // grows from 80 to 300. The cells come from the points the whole sprite draws: not from the
  // ring's declared bounds, 20 twips wider, nor from the kept ring alone.
  const result = uiElements(movies, [
    entry("sliced", {
      source: { child: /^mcSliced$/ },
      keep: [/^mcSliced\/mcRing/],
      size: [23, 12],
    }),
  ]);
  expect(result.missing).toEqual([]);
  expect(result.symbols).toEqual([
    {
      name: "sliced",
      viewBox: [-230, -120, 460, 240],
      layers: [{ _tag: "Fill", d: SLICED_RING, paint: { colour: "#ffffff" } }],
    },
  ]);
});

test("a sprite with a scaling grid measures its cells from the paints a colour leaves out too", () => {
  const result = uiElements(movies, [
    entry("sliced", { source: { child: /^mcSliced$/ }, onlyColour: "#ffffff", size: [23, 12] }),
  ]);
  expect(result.missing).toEqual([]);
  expect(result.symbols.map((symbol) => [symbol.viewBox, symbol.layers])).toEqual([
    [[-230, -120, 460, 240], [{ _tag: "Fill", d: SLICED_RING, paint: { colour: "#ffffff" } }]],
  ]);
});

test("a nine-slice axis keeps the cells outside the grid and scales the grid", () => {
  const axis = sliceAxis(-100, 100, -40, 40, 2, 1000);
  expect([-100, -40, 0, 40, 100].map(axis)).toEqual([800, 860, 1000, 1140, 1200]);
  // a grid wider than the drawing is cut to it; at scale 1 nothing moves
  expect([-100, 0, 100].map(sliceAxis(-100, 100, -300, 300, 1, 0))).toEqual([-100, 0, 100]);
});

test("an absent class, a wrong size and an empty path are missing, each with its reason", () => {
  const result = uiElements(movies, [
    entry("noClass", { source: { className: "NoSuchClass" } }),
    entry("wrongSize", { keep: [/^mcFill/], size: [6, 5] }),
    entry("noPath", { keep: [/^mcNothing/] }),
  ]);
  expect(result.symbols).toEqual([]);
  expect(result.missing).toEqual([
    { movie: UI_MOVIES.overlay, name: "noClass", reason: "no class NoSuchClass" },
    { movie: UI_MOVIES.overlay, name: "noPath", reason: "nothing matches /^mcNothing/" },
    { movie: UI_MOVIES.overlay, name: "wrongSize", reason: "size 5 × 5, expected 6 × 5" },
  ]);
});

test("a game without the interface movies gets a row per movie and no file", async () => {
  await withStageContext({}, async (context) => {
    expect(await buildUiElements(context, [frameInput])).toBeUndefined();
    const report = context.coverage.build("0.0.0.1");
    expect(report.unresolved).toEqual([
      {
        kind: "ui-elements",
        reference: UI_MOVIES.common,
        reason: "not in any bundle; its elements are not drawn",
      },
      {
        kind: "ui-elements",
        reference: UI_MOVIES.deckBuilder,
        reason: "not in any bundle; its elements are not drawn",
      },
      {
        kind: "ui-elements",
        reference: UI_MOVIES.journal,
        reason: "not in any bundle; its elements are not drawn",
      },
      {
        kind: "ui-elements",
        reference: UI_MOVIES.overlay,
        reason: "not in any bundle; its elements are not drawn",
      },
    ]);
    expect(sourceRow(report, "ui-elements", undefined)).toEqual({
      family: "ui-elements",
      found: 0,
      emitted: 0,
      skipped: [],
    });
  });
});

test("the stage writes the file of the elements it found", async () => {
  await withStageContext(
    {},
    async (context) => {
      const name = await buildUiElements(context, [frameInput]);
      expect(name).toMatch(/^ui-elements.[0-9a-f]{16}.json$/);
      const file = Schema.decodeUnknownSync(UiElementsFile)(
        readJson(join(context.dataDir, name ?? "")),
      );
      expect(
        file.sources.map((source) => [source.bundle, source.depotPath, source.recordIndex]),
      ).toEqual([
        ["startup.bundle", UI_MOVIES.worldmap, 0],
        ["startup.bundle", UI_MOVIES.overlay, 0],
      ]);
      expect([file.frames.map((frame) => frame.name), file.symbols, file.bitmaps]).toEqual([
        ["frameInput"],
        [],
        [],
      ]);
    },
    [...FIXTURE_PARTS, uiElementsPart],
  );
});

test("a row of the journal movie is read from UI_MOVIES.journal", () => {
  const journal = new Map([[UI_MOVIES.journal, { movie, sources: { textures: new Map() } }]]);
  const result = uiElements(journal, [
    entry("journalBorder", {
      movie: "journal",
      source: { child: /^mcInput\/mcBorder$/ },
      size: [5, 5],
    }),
  ]);
  expect(result.symbols.map((symbol) => symbol.name)).toEqual(["journalBorder"]);
  expect(result.missing).toEqual([]);
});

test("the table names only the five movies, and its symbols and bitmaps are the browser's lists", () => {
  expect(new Set(UI_ELEMENTS.map((each) => each.movie))).toEqual(
    new Set(["worldmap", "overlay", "common", "journal", "deckBuilder"]),
  );
  expect(UI_ELEMENTS.map((each) => each.name)).toEqual([
    ...new Set(UI_ELEMENTS.map((each) => each.name)),
  ]);
  const named = (kind: string) =>
    new Set(UI_ELEMENTS.filter((each) => each.kind === kind).map((each) => each.name));
  expect([named("symbol"), named("bitmap")]).toEqual([
    new Set([...UI_SYMBOL_NAMES, ...GWENT_CARD_PART_NAMES]),
    new Set(UI_BITMAP_NAMES),
  ]);
});

test("every frame is wider and taller than its two slices, which frameDocument divides the middle by", () => {
  const narrow = UI_ELEMENTS.flatMap((each) =>
    each.kind === "frame" && each.size.some((side) => side <= 2 * each.slice) ? [each.name] : [],
  );
  expect(narrow).toEqual([]);
});
