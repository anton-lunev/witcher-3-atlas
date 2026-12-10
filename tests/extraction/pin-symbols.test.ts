import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Schema } from "effect";
import { expect, test } from "vitest";
import { PinSymbolsFile } from "../../src/data/schema.ts";
import { parseResource } from "../../tools/extract/cr2w.ts";
import { openGame } from "../../tools/extract/game.ts";
import { PIN_MOVIE, buildPinSymbols } from "../../tools/extract/pin-symbols.ts";
import { runExtract } from "../../tools/extract/run.ts";
import { swfTexturesOf } from "../../tools/extract/swf.ts";
import { contentHash } from "../../tools/hash.ts";
import {
  FIXTURE_MOVIE,
  FIXTURE_TEXTURE,
  pinMovieResource,
} from "../../tools/fixtures/pin-symbols.ts";
import {
  emptyDir,
  filesOf,
  fixtureGame,
  loadAtlas,
  readJson,
  sourceRow,
  withStageContext,
} from "./helpers.ts";

// One run that the read-only tests share.
const gameRoot = fixtureGame();
const out = emptyDir();
await runExtract({ gameRoot, out, detailRegions: ["fixture-land"] });
const { atlas, coverage } = loadAtlas(out);
const symbolsFile = () =>
  Schema.decodeUnknownSync(PinSymbolsFile)(readJson(join(out, atlas.pinSymbols!)));

test("the movie is the first chunk's tail, and the texture chunk decodes", () => {
  const game = openGame(gameRoot);
  try {
    const bytes = game.read(PIN_MOVIE);
    const resource = parseResource(bytes, PIN_MOVIE);
    expect(resource.chunks.map((chunk) => chunk.className)).toEqual([
      "CSwfResource",
      "CSwfTexture",
    ]);
    expect([...resource.chunks[0]!.tail.subarray(4, 8)]).toEqual([0x43, 0x46, 0x58, 12]);
    const texture = swfTexturesOf(resource, PIN_MOVIE).get(FIXTURE_TEXTURE.linkageName);
    expect([
      texture?.width,
      texture?.height,
      [...texture!.rgba.subarray(0, 4)],
      [...texture!.rgba.subarray(16, 20)],
    ]).toEqual([8, 8, [255, 255, 255, 255], [0, 0, 0, 255]]);
  } finally {
    game.close();
  }
});

test("the run writes the pin symbols and names them in atlas.json", () => {
  expect(atlas.pinSymbols).toMatch(/^data\/pin-symbols\.[0-9a-f]{16}\.json$/);
  const file = symbolsFile();
  expect(file.source).toMatchObject({
    bundle: "startup.bundle",
    depotPath: PIN_MOVIE,
    recordIndex: 0,
  });
  expect(file.spriteClass).toBe("panel_worldmap_fla.PinIcon_122");
  expect(file.symbols.map((symbol) => [symbol.id, symbol.viewBox])).toEqual([
    ["Archmaster", [-60, -30, 120, 60]],
    ["ArmorRepairTable", [-25, -43, 75, 68]],
    ["Beehive", [-127, -128, 254, 256]],
    ["Blacksmith", [72, 72, 288, 576]],
    ["Container", [-50, -50, 100, 100]],
    // The fixture's EnemyDead cross, outlined white (tools/extract/collectible-symbols.ts).
    ["Corpse", [-75, -75, 150, 150]],
    ["EnemyDead", [-60, -60, 120, 120]],
    ["Entrance", [-20, -20, 40, 40]],
    // Drawn by the atlas: the game has no Gwent pin.
    ["GwentPlayer", [-144, -119, 288, 235]],
    ["Herb", [-66, -66, 132, 72]],
    ["Herbalist", [-66, -66, 132, 72]],
    ["HollowTree", [-120, -141, 240, 274]],
    ["Innkeeper", [-66, -66, 132, 72]],
    ["QuestReturn", [16, 16, 184, 328]],
    ["RoadSign", [-100, -100, 200, 200]],
    ["Shopkeeper", [-20, -20, 40, 40]],
    ["Whetstone", [-50, -50, 120, 60]],
  ]);
  // No whitespace between the tokens; path data holds spaces inside its strings.
  const text = readFileSync(join(out, atlas.pinSymbols!), "utf8");
  expect(text).toBe(JSON.stringify(JSON.parse(text)));
});

test("each pin's pictures are content-hashed files, one per pixel ratio, written once", () => {
  const symbols = symbolsFile().symbols;
  const named = symbols.flatMap((symbol) => [...symbol.map.files, ...symbol.legend.files]);
  for (const file of named) {
    const match = /^data\/pins\/[A-Za-z]+-(?:map|legend)\.([0-9a-f]{16})\.(?:svg|webp)$/.exec(file);
    expect(match, file).not.toBeNull();
    expect(contentHash(readFileSync(join(out, file)))).toBe(match?.[1]);
  }
  // Identical pictures at two ratios share one file, and nothing else lands in the folder.
  expect(filesOf(join(out, "data/pins"))).toEqual(
    [...new Set(named)].map((file) => file.slice("data/pins/".length)).toSorted(),
  );
  expect(filesOf(join(out, "data")).some((name) => name.startsWith("pin-bitmap."))).toBe(false);
});

test("a pin that is one bitmap is a lossless raster at every ratio, enlarged or not", () => {
  const entrance = symbolsFile().symbols.find((symbol) => symbol.id === "Entrance");
  expect(entrance?.map.files.map((file) => file.split(".").at(-1))).toEqual([
    expect.stringMatching(/^(?:webp|png)$/),
    expect.stringMatching(/^(?:webp|png)$/),
    expect.stringMatching(/^(?:webp|png)$/),
  ]);
});

test("the pictures sit in JPEXS's pin box with the anchor where the old canvas drew it", () => {
  const roadSign = symbolsFile().symbols.find((symbol) => symbol.id === "RoadSign");
  expect(roadSign?.map).toMatchObject({ width: 83, height: 92 });
  expect(roadSign?.map.anchor.map((value) => Math.round(value * 1000) / 1000)).toEqual([
    39.797, 41.781,
  ]);
  expect(roadSign?.legend).toMatchObject({ width: 76, height: 84 });
});

test("the coverage report counts the frames and names the pin type without a symbol", () => {
  expect(sourceRow(coverage, "pin-symbols", undefined)).toEqual({
    family: "pin-symbols",
    found: 13,
    emitted: 13,
    skipped: [],
  });
  expect(coverage.unresolved.filter((row) => row.kind.startsWith("pin-symbol"))).toEqual([
    {
      kind: "pin-symbol",
      reference: "NoticeBoard",
      reason: "no frame with this label; drawn as a badge",
    },
    {
      kind: "pin-symbol",
      reference: "TreasureHuntMappin",
      reason: "no frame with this label; drawn as a badge",
    },
  ]);
});

test("a game without the movie gets a coverage row and no file", async () => {
  await withStageContext({}, async (context) => {
    expect(
      await buildPinSymbols({ ...context, game: { ...context.game, find: () => undefined } }, [
        "RoadSign",
      ]),
    ).toBeUndefined();
    const report = context.coverage.build("0.0.0.1");
    expect(report.unresolved).toEqual([
      {
        kind: "pin-symbols",
        reference: PIN_MOVIE,
        reason: "not in any bundle; pins are drawn as badges",
      },
    ]);
    expect(report.sources).toEqual([]);
    expect(existsSync(context.dataDir)).toBe(false);
  });
});

test("the skipped frames reach the coverage report merged and sorted by reason", async () => {
  // Frame 0's label is not a symbol id, and without the texture frame 4 is a bitmap fill.
  const movie = {
    ...FIXTURE_MOVIE,
    characters: FIXTURE_MOVIE.characters.map((character) =>
      character.kind === "sprite" && character.id === 20
        ? {
            ...character,
            tags: character.tags.map((control) =>
              control.kind === "label" && control.name === "RoadSign"
                ? { ...control, name: "Road Sign" }
                : control,
            ),
          }
        : character,
    ),
  };
  await withStageContext({}, async (context) => {
    const game = {
      ...context.game,
      load: (depotPath: string) =>
        depotPath === PIN_MOVIE
          ? { bundle: "startup.bundle", bytes: pinMovieResource(movie, false) }
          : context.game.load(depotPath),
    };
    await buildPinSymbols({ ...context, game }, []);
    expect(sourceRow(context.coverage.build("0.0.0.1"), "pin-symbols", undefined)).toEqual({
      family: "pin-symbols",
      found: 6,
      emitted: 4,
      skipped: [
        { reason: "bitmap fill", count: 1 },
        { reason: "label not a symbol id", count: 1 },
      ],
    });
  });
});
