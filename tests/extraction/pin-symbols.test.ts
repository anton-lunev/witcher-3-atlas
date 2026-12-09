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
  expect(file.symbols.map((symbol) => [symbol.id, symbol.frame, symbol.viewBox])).toEqual([
    ["ArmorRepairTable", 3, [-25, -43, 75, 68]],
    ["Entrance", 4, [-20, -20, 40, 40]],
    ["QuestReturn", 5, [16, 16, 184, 328]],
    ["RoadSign", 0, [-100, -100, 200, 200]],
    ["Whetstone", 2, [-50, -50, 120, 60]],
  ]);
  // No whitespace between the tokens; path data holds spaces inside its strings.
  const text = readFileSync(join(out, atlas.pinSymbols!), "utf8");
  expect(text).toBe(JSON.stringify(JSON.parse(text)));
});

test("the run writes each Image's PNG under the name the symbols file gives it", () => {
  const images = symbolsFile().symbols.flatMap((symbol) =>
    symbol.layers.flatMap((layer) => (layer._tag === "Image" ? [layer.href] : [])),
  );
  expect(images).toEqual([expect.stringMatching(/^data\/pin-bitmap\.[0-9a-f]{16}\.png$/)]);
  const png = readFileSync(join(out, images[0]!));
  expect(images[0]).toBe(`data/pin-bitmap.${contentHash(png)}.png`);
  expect(filesOf(join(out, "data")).filter((name) => name.startsWith("pin-bitmap."))).toEqual([
    images[0]!.slice("data/".length),
  ]);
});

test("the coverage report counts the frames and names the pin type without a symbol", () => {
  expect(sourceRow(coverage, "pin-symbols", undefined)).toEqual({
    family: "pin-symbols",
    found: 5,
    emitted: 5,
    skipped: [],
  });
  expect(coverage.unresolved.filter((row) => row.kind.startsWith("pin-symbol"))).toEqual([
    {
      kind: "pin-symbol",
      reference: "NoticeBoard",
      reason: "no frame with this label; drawn as a badge",
    },
  ]);
});

test("a game without the movie gets a coverage row and no file", async () => {
  await withStageContext({}, (context) => {
    expect(
      buildPinSymbols({ ...context, game: { ...context.game, find: () => undefined } }, [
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
  await withStageContext({}, (context) => {
    const game = {
      ...context.game,
      load: (depotPath: string) =>
        depotPath === PIN_MOVIE
          ? { bundle: "startup.bundle", bytes: pinMovieResource(movie, false) }
          : context.game.load(depotPath),
    };
    buildPinSymbols({ ...context, game }, []);
    expect(sourceRow(context.coverage.build("0.0.0.1"), "pin-symbols", undefined)).toEqual({
      family: "pin-symbols",
      found: 5,
      emitted: 3,
      skipped: [
        { reason: "bitmap fill", count: 1 },
        { reason: "label not a symbol id", count: 1 },
      ],
    });
  });
});
