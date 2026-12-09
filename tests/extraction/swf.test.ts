import { deflateSync, inflateSync } from "node:zlib";
import { expect, test } from "vitest";
import { MissingResource, UnsupportedVersion } from "../../tools/extract/errors.ts";
import { type PinSources, pinSymbols } from "../../tools/extract/pin-symbols.ts";
import { parseMovie, readSwfTail } from "../../tools/extract/swf.ts";
import {
  FIXTURE_FONT_MOVIE,
  FIXTURE_MOVIE,
  FIXTURE_TEXTURE,
} from "../../tools/fixtures/pin-symbols.ts";
import { type MovieFixture, writeMovie, writeSwfTail } from "../../tools/fixtures/write-swf.ts";
import { caught, corruptInput } from "./helpers.ts";

const FILE = "fixture.redswf";
const CLASS = "panel_worldmap_fla.PinIcon_122";
const body = writeMovie(FIXTURE_MOVIE);
const fontTail = writeSwfTail(writeMovie(FIXTURE_FONT_MOVIE), { version: 15 });
const font = readSwfTail(fontTail, "fonts.redswf");
const SOURCES: PinSources = {
  textures: new Map([[FIXTURE_TEXTURE.linkageName, FIXTURE_TEXTURE]]),
  fonts: {
    movie: parseMovie(font.body, font.version, "fonts.redswf"),
    classes: new Map([["NormalFont", { name: "Fixture Sans", bold: false, italic: false }]]),
  },
};
const symbolsOf = (fixture: MovieFixture, sources: PinSources = SOURCES) =>
  pinSymbols(parseMovie(writeMovie(fixture), 12, FILE), CLASS, sources);
const fixtureSet = symbolsOf(FIXTURE_MOVIE);
const symbol = (id: string) => fixtureSet.symbols.find((each) => each.id === id);
const dropping = (id: number, bytes: number): MovieFixture => ({
  ...FIXTURE_MOVIE,
  characters: FIXTURE_MOVIE.characters.map((character) =>
    (character.kind === "shape" || character.kind === "sprite") && character.id === id
      ? { ...character, dropLastBytes: bytes }
      : character,
  ),
});
const failure = (run: () => unknown) => {
  const { file, offset, reason } = corruptInput(run);
  return { file, offset, reason };
};

test("the tail gives the body back without its padding", () => {
  const tail = writeSwfTail(body);
  expect(body.length).toBe(618);
  expect([...tail.subarray(4, 8)]).toEqual([0x43, 0x46, 0x58, 12]);
  expect(tail.length - 12 - 4).toBe(
    new DataView(tail.buffer, tail.byteOffset).getUint32(0, true) - 8,
  );
  const read = readSwfTail(tail, FILE);
  expect(read.version).toBe(12);
  expect(Buffer.compare(read.body, body)).toBe(0);
});

test("the movie header, the characters and the class names", () => {
  const movie = parseMovie(body, 12, FILE);
  expect([movie.frame, movie.frameRate, movie.frameCount]).toEqual([
    { xMin: 0, yMin: 0, xMax: 2000, yMax: 1000 },
    24,
    1,
  ]);
  expect([...movie.characters.values()].map((character) => [character.id, character.kind])).toEqual(
    [
      [1, "shape"],
      [2, "shape"],
      [3, "shape"],
      [4, "shape"],
      [7, "subImage"],
      [5, "shape"],
      [8, "text"],
      [10, "sprite"],
      [20, "sprite"],
    ],
  );
  expect([...movie.classes]).toEqual([
    ["fixture.MapMenu", 0],
    [CLASS, 20],
  ]);
  expect([...movie.externalImages.values()]).toEqual([
    { id: 0x90000, fileName: "panel-worldmap{fixture}_i1.dds", width: 8, height: 8 },
  ]);
  const sprite = movie.characters.get(20);
  if (sprite?.kind !== "sprite") throw new Error("no pin sprite");
  expect(
    sprite.frames.map((frame) => [
      frame.index,
      frame.label,
      frame.display.map((placement) => [
        placement.depth,
        placement.characterId,
        placement.clipDepth,
      ]),
    ]),
  ).toEqual([
    [0, "RoadSign", [[1, 1, undefined]]],
    [1, undefined, [[1, 1, undefined]]],
    [2, "Whetstone", [[1, 2, undefined]]],
    [
      3,
      "ArmorRepairTable",
      [
        [1, 4, 2],
        [2, 10, undefined],
        [3, 1, undefined],
      ],
    ],
    [4, "Entrance", [[1, 5, undefined]]],
    [5, "QuestReturn", [[1, 8, undefined]]],
  ]);
  expect(sprite.frames[3]!.display[1]!.name).toBe("mcInner");
  expect(sprite.frames[3]!.display[2]!.matrix).toEqual({
    a: 0.25,
    b: 0,
    c: 0,
    d: 0.25,
    tx: 0,
    ty: 0,
  });
});

test("a square with a hole: the hole's edges carry the fill on their other side and are walked reversed", () => {
  expect(symbol("RoadSign")).toEqual({
    id: "RoadSign",
    frame: 0,
    viewBox: [-100, -100, 200, 200],
    layers: [
      {
        _tag: "Fill",
        d: "M-100 -100L100 -100L100 100L-100 100L-100 -100ZM40 -40L-40 -40L-40 40L40 40L40 -40Z",
        paint: { colour: "#ffffff", role: "glyph" },
      },
    ],
  });
});

test("two fills share an edge, and a colour without a role keeps only its literal value", () => {
  expect(symbol("Whetstone")).toEqual({
    id: "Whetstone",
    frame: 2,
    viewBox: [-50, -50, 120, 60],
    layers: [
      {
        _tag: "Fill",
        d: "M10 -50L10 10L-50 10L-50 -50L10 -50Z",
        paint: { colour: "#ff9900", role: "quest" },
      },
      { _tag: "Fill", d: "M10 10L10 -50L70 -50L70 10L10 10Z", paint: { colour: "#123456" } },
    ],
  });
});

test("a curved edge in a nested sprite, clipped by a mask, under a shape above the mask", () => {
  expect(symbol("ArmorRepairTable")).toEqual({
    id: "ArmorRepairTable",
    frame: 3,
    viewBox: [-25, -43, 75, 68],
    layers: [
      {
        _tag: "Clip",
        clips: ["M-50 -50L50 -50L50 50L-50 50L-50 -50Z"],
        layers: [
          {
            _tag: "Fill",
            d: "M70 -10L10 -10Q40 -70 70 -10Z",
            paint: { colour: "#89d889", role: "travel" },
          },
          {
            _tag: "Stroke",
            d: "M70 -10Q40 -70 10 -10",
            paint: { colour: "#343433", role: "dark" },
            width: 6,
            cap: "butt",
            join: "miter",
            miterLimit: 3,
          },
        ],
      },
      {
        _tag: "Fill",
        d: "M-25 -25L25 -25L25 25L-25 25L-25 -25ZM10 -10L-10 -10L-10 10L10 10L10 -10Z",
        paint: { colour: "#ffffff", role: "glyph" },
      },
    ],
  });
});

test("a tinted sub-image becomes an Image of its crop, with the colour transform in its pixels", () => {
  expect(fixtureSet.symbols.map((each) => each.id)).toEqual([
    "ArmorRepairTable",
    "Entrance",
    "QuestReturn",
    "RoadSign",
    "Whetstone",
  ]);
  expect(fixtureSet.skipped).toEqual([]);
  const entrance = symbol("Entrance");
  expect(entrance).toEqual({
    id: "Entrance",
    frame: 4,
    viewBox: [-20, -20, 40, 40],
    layers: [
      {
        _tag: "Image",
        href: expect.stringMatching(/^data\/pin-bitmap\.[0-9a-f]{16}\.png$/),
        width: 4,
        height: 4,
        matrix: [10, 0, 0, 10, -20, -20],
        clip: "M-20 -20L20 -20L20 20L-20 20L-20 -20Z",
        smooth: true,
      },
    ],
  });
  expect(fixtureSet.bitmaps.map((each) => each.href)).toEqual([
    entrance?.layers[0]?._tag === "Image" ? entrance.layers[0].href : "",
  ]);
  const png = fixtureSet.bitmaps[0]!.png;
  expect([...png.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  // 255 × 79/256 + 176 = 254.7 → 255; 255 × 79/256 = 78.7 → 79: every pixel of the white block, none of the black ones
  // signature 8, IHDR 25, then the one IDAT's length and type: its data runs to its CRC, before the 12-byte IEND
  const pixels = inflateSync(png.subarray(41, png.length - 12 - 4));
  expect([...pixels]).toEqual(
    Array.from({ length: 4 }, () => [
      0,
      ...Array.from({ length: 4 }, () => [255, 79, 79, 255]).flat(),
    ]).flat(),
  );
});

test("a text field becomes its font's glyph, laid out as Flash lays out a field, under its drop shadow", () => {
  const questReturn = symbol("QuestReturn");
  expect(questReturn).toEqual({
    id: "QuestReturn",
    frame: 5,
    viewBox: [16, 16, 184, 328],
    layers: [
      {
        _tag: "Filter",
        filters: [
          {
            type: "dropShadow",
            colour: "#333333",
            alpha: 1,
            blurX: 2,
            blurY: 2,
            passes: 1,
            strength: 20,
            angle: 51471 / 65536,
            distance: 0,
            knockout: false,
          },
        ],
        layers: [
          { _tag: "Fill", d: "M36 36L180 36L180 324L36 324L36 36Z", paint: { colour: "#d9b495" } },
        ],
      },
    ],
  });
  expect(symbolsOf(FIXTURE_MOVIE, { textures: SOURCES.textures }).skipped).toEqual([
    { label: "QuestReturn", frame: 5, reason: "text field" },
  ]);
  expect(symbolsOf(FIXTURE_MOVIE, { textures: new Map() }).skipped).toEqual([
    { label: "Entrance", frame: 4, reason: "bitmap fill" },
    { label: "QuestReturn", frame: 5, reason: "text field" },
  ]);
});

test("a fill drawn on the side the convention does not expect still gives its area", () => {
  const mirrored: MovieFixture = {
    frame: [0, 0, 2000, 1000],
    frameRate: 24,
    symbols: [[20, CLASS]],
    characters: [
      {
        kind: "shape",
        version: 1,
        id: 1,
        bounds: [-50, -50, 50, 50],
        fills: [{ kind: "solid", rgba: [255, 255, 255, 255] }],
        lines: [],
        records: [
          { kind: "style", moveTo: [-50, -50], fill1: 1 },
          { kind: "line", dx: 0, dy: 100 },
          { kind: "line", dx: 100, dy: 0 },
          { kind: "line", dx: 0, dy: -100 },
          { kind: "line", dx: -100, dy: 0 },
        ],
      },
      {
        kind: "sprite",
        id: 20,
        tags: [
          { kind: "label", name: "Bed" },
          { kind: "place", depth: 1, charId: 1 },
          { kind: "show" },
        ],
      },
    ],
  };
  expect(symbolsOf(mirrored).symbols).toEqual([
    {
      id: "Bed",
      frame: 0,
      viewBox: [-50, -50, 100, 100],
      layers: [
        {
          _tag: "Fill",
          d: "M-50 -50L-50 50L50 50L50 -50L-50 -50Z",
          paint: { colour: "#ffffff", role: "glyph" },
        },
      ],
    },
  ]);
});

/** A movie whose pin sprite has one labelled frame placing shape 1, `square` twips wide, with `bounds`. */
const oneFrame = (
  label: string,
  bounds: readonly [number, number, number, number],
): MovieFixture => ({
  frame: [0, 0, 2000, 1000],
  frameRate: 24,
  symbols: [[20, CLASS]],
  characters: [
    {
      kind: "shape",
      version: 1,
      id: 1,
      bounds,
      fills: [{ kind: "solid", rgba: [255, 255, 255, 255] }],
      lines: [],
      records: [
        { kind: "style", moveTo: [0, 0], fill1: 1 },
        { kind: "line", dx: 0, dy: 0 },
      ],
    },
    {
      kind: "sprite",
      id: 20,
      tags: [
        { kind: "label", name: label },
        { kind: "place", depth: 1, charId: 1 },
        { kind: "show" },
      ],
    },
  ],
});

test("a frame label that is not a symbol id is a skipped frame", () => {
  const set = symbolsOf(oneFrame("Road-Sign", [-10, -10, 10, 10]));
  expect([set.symbols, set.skipped]).toEqual([
    [],
    [{ label: "Road-Sign", frame: 0, reason: "label not a symbol id" }],
  ]);
});

test("a frame whose viewBox rounds to no width or height is a skipped frame", () => {
  const set = symbolsOf(oneFrame("Dot", [0, 0, 0, 0]));
  expect([set.symbols, set.skipped]).toEqual([
    [],
    [{ label: "Dot", frame: 0, reason: "empty viewBox" }],
  ]);
});

test("a frame label without its NUL is refused at the string's first byte", () => {
  const bytes = writeMovie(oneFrame("Dot", [-10, -10, 10, 10]));
  const at = Buffer.from(bytes).indexOf("Dot ");
  // The label now runs to the end of its tag.
  bytes[at + 3] = 0x78;
  expect(failure(() => parseMovie(bytes, 12, FILE))).toEqual({
    file: FILE,
    offset: at,
    reason: "string has no terminating NUL",
  });
});

test("truncation at each level names the file and the offset", () => {
  const tail = writeSwfTail(body);
  const padded = new Uint8Array(4096).fill(0x5a);
  padded.set(body);
  expect(failure(() => readSwfTail(tail.subarray(0, 10), FILE))).toMatchObject({
    file: FILE,
    offset: 8,
  });
  expect(failure(() => readSwfTail(tail.subarray(0, tail.length - 20), FILE))).toMatchObject({
    file: FILE,
    offset: 0,
  });
  const stream = failure(() =>
    readSwfTail(
      writeSwfTail(body, { stream: deflateSync(padded, { level: 9 }).subarray(0, 20) }),
      FILE,
    ),
  );
  expect(stream).toMatchObject({ file: FILE, offset: 12 });
  expect(stream.reason).toMatch(/^zlib stream: /);
  expect(
    failure(() =>
      readSwfTail(writeSwfTail(body, { declaredLength: body.length + 8 + 4096 }), FILE),
    ),
  ).toEqual({ file: FILE, offset: 8, reason: "declares 4722 bytes; the stream holds 4104" });
  expect(failure(() => parseMovie(body.subarray(0, body.length - 1), 12, FILE))).toMatchObject({
    file: FILE,
    offset: 616,
  });
  expect(failure(() => parseMovie(body.subarray(0, 20), 12, FILE))).toEqual({
    file: FILE,
    offset: 11,
    reason: "tag 2 runs past 20",
  });
  expect(failure(() => parseMovie(writeMovie(dropping(1, 1)), 12, FILE))).toMatchObject({
    file: FILE,
    offset: 51,
  });
  expect(failure(() => parseMovie(writeMovie(dropping(20, 2)), 12, FILE))).toEqual({
    file: FILE,
    offset: 557,
    reason: "no End tag",
  });
});

test("a declared length below the 8 bytes of the header is corrupt input", () => {
  expect(failure(() => readSwfTail(writeSwfTail(body, { declaredLength: 7 }), FILE))).toEqual({
    file: FILE,
    offset: 8,
    reason: "declares 7 bytes, fewer than the 8 of the header",
  });
});

test("the font movie is read as SWF 15, as the interface movies are", () => {
  expect(font.version).toBe(15);
  expect(Buffer.compare(font.body, writeMovie(FIXTURE_FONT_MOVIE))).toBe(0);
});

test("the root timeline is built by the rules of a sprite's frames", () => {
  const movie = parseMovie(
    writeMovie({
      ...FIXTURE_MOVIE,
      root: [
        { kind: "label", name: "start" },
        { kind: "place", depth: 2, charId: 1, name: "mcSecond" },
        { kind: "place", depth: 1, charId: 10, name: "mcFirst", matrix: { scale: 0.5 } },
      ],
    }),
    12,
    FILE,
  );
  expect(movie.root).toEqual([
    {
      index: 0,
      label: "start",
      display: [
        {
          depth: 1,
          characterId: 10,
          matrix: { a: 0.5, b: 0, c: 0, d: 0.5, tx: 0, ty: 0 },
          name: "mcFirst",
        },
        {
          depth: 2,
          characterId: 1,
          matrix: { a: 1, b: 0, c: 0, d: 1, tx: 0, ty: 0 },
          name: "mcSecond",
        },
      ],
    },
  ]);
  expect(parseMovie(body, 12, FILE).root).toEqual([{ index: 0, display: [] }]);
});

test("a DefineScalingGrid gives its sprite's grid, in twips; a movie without one has none", () => {
  const movie = parseMovie(
    writeMovie({ ...FIXTURE_MOVIE, scalingGrids: [[10, [-40, -30, 40, 30]]] }),
    12,
    FILE,
  );
  expect([...movie.scalingGrids]).toEqual([[10, { xMin: -40, yMin: -30, xMax: 40, yMax: 30 }]]);
  expect(parseMovie(body, 12, FILE).scalingGrids.size).toBe(0);
});

test("an unknown signature or SWF version is reported, not guessed at", () => {
  expect(caught(() => readSwfTail(writeSwfTail(body, { version: 13 }), FILE))).toEqual(
    new UnsupportedVersion({ file: FILE, found: "SWF 13", supported: "SWF 12, 15" }),
  );
  expect(caught(() => readSwfTail(writeSwfTail(body, { signature: "CWS" }), FILE))).toEqual(
    new UnsupportedVersion({ file: FILE, found: "signature CWS", supported: "signature CFX" }),
  );
});

// `fixture.MapMenu` names character 0, which is not in `characters`, so it is not a sprite.
test("a movie without the pin sprite's class is a missing resource", () => {
  const movie = parseMovie(body, 12, FILE);
  expect(caught(() => pinSymbols(movie, "panel_worldmap_fla.NoSuchIcon", SOURCES))).toEqual(
    new MissingResource({ depotPath: `${FILE}#panel_worldmap_fla.NoSuchIcon` }),
  );
  expect(caught(() => pinSymbols(movie, "fixture.MapMenu", SOURCES))).toEqual(
    new MissingResource({ depotPath: `${FILE}#fixture.MapMenu` }),
  );
});
