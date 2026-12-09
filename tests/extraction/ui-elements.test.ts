import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { UiElementsFile } from "../../src/data/schema.ts";
import { UI_BITMAP_NAMES, UI_SYMBOL_NAMES } from "../../src/ui/ui-element-names.ts";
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
      layers: [{ _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } }],
    },
  ]);
  expect(result.missing).toEqual([]);
});

test("a translucent fill keeps its alpha, and withoutFill leaves it out", () => {
  const whole = uiElements(movies, [entry("inputWhole", {})]);
  expect(whole.symbols[0]?.layers).toEqual([
    { _tag: "Fill", d: SQUARE, paint: { colour: "#0e0d0c", alpha: 0.898 } },
    { _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } },
  ]);
  const framed = uiElements(movies, [entry("inputFramed", { withoutFill: "#0e0d0ce5" })]);
  expect(framed.symbols[0]?.layers).toEqual([
    { _tag: "Fill", d: RING, paint: { colour: "#ffffff", role: "glyph" } },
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
  await withStageContext({}, (context) => {
    expect(buildUiElements(context, [frameInput])).toBeUndefined();
    const report = context.coverage.build("0.0.0.1");
    expect(report.unresolved).toEqual([
      {
        kind: "ui-elements",
        reference: UI_MOVIES.common,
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
    (context) => {
      const name = buildUiElements(context, [frameInput]);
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

test("the table names only the four movies, and its symbols and bitmaps are the browser's lists", () => {
  expect(new Set(UI_ELEMENTS.map((each) => each.movie))).toEqual(
    new Set(["worldmap", "overlay", "common", "journal"]),
  );
  expect(UI_ELEMENTS.map((each) => each.name)).toEqual([
    ...new Set(UI_ELEMENTS.map((each) => each.name)),
  ]);
  const named = (kind: string) =>
    new Set(UI_ELEMENTS.filter((each) => each.kind === kind).map((each) => each.name));
  expect([named("symbol"), named("bitmap")]).toEqual([
    new Set(UI_SYMBOL_NAMES),
    new Set(UI_BITMAP_NAMES),
  ]);
});
