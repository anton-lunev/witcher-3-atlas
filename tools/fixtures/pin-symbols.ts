import {
  FONTS_XML,
  HUD_DIALOG_MOVIE,
  PIN_MOVIE,
  PIN_SPRITE_CLASS,
} from "../extract/pin-symbols.ts";
import type { SwfTexture } from "../extract/swf.ts";
import { BACKDROP_CLASS, HUB_CLASS_PREFIX, UNIVERSE_CLASS } from "../extract/world-view.ts";
import type { FixturePart } from "./build.ts";
import { u32 } from "./encode.ts";
import { encodeSolidBlocks } from "./write-texture-cache.ts";
import { type MovieFixture, writeMovie, writeSwfTail } from "./write-swf.ts";
import { prop, writeResource } from "./write-resource.ts";

const FONT_MOVIE = "gameplay/gui_new/swf/witcher3/fonts_en.redswf";
const TEXTURE = "panel-worldmap{fixture}_i1.dds";
const WHITE = [255, 255, 255, 255] as const;

/** The four edges of a square of side `size` from the current point, clockwise on screen. */
const square = (size: number) =>
  [
    { kind: "line", dx: size, dy: 0 },
    { kind: "line", dx: 0, dy: size },
    { kind: "line", dx: -size, dy: 0 },
    { kind: "line", dx: 0, dy: -size },
  ] as const;

/**
 * The fixture movie: the atlas's own drawing (squares, a dome and a
 * rectangle as the one glyph), not game artwork. Coordinates are in twips.
 */
export const FIXTURE_MOVIE: MovieFixture = {
  frame: [0, 0, 2000, 1000],
  frameRate: 24,
  characters: [
    {
      kind: "shape",
      version: 1,
      id: 1,
      bounds: [-100, -100, 100, 100],
      fills: [{ kind: "solid", rgba: WHITE }],
      lines: [],
      // Both squares run clockwise on screen, so the hole uses the other fill side.
      records: [
        { kind: "style", moveTo: [-100, -100], fill1: 1 },
        ...square(200),
        { kind: "style", moveTo: [-40, -40], fill0: 1, fill1: 0 },
        ...square(80),
      ],
    },
    {
      kind: "shape",
      version: 2,
      id: 2,
      longHeader: true,
      bounds: [-60, -30, 60, 30],
      fills: [
        { kind: "solid", rgba: [255, 153, 0, 255] },
        { kind: "solid", rgba: [18, 52, 86, 255] },
      ],
      lines: [],
      records: [
        { kind: "style", moveTo: [0, -30], fill0: 2, fill1: 1 },
        { kind: "line", dx: 0, dy: 60 },
        { kind: "style", fill0: 0 },
        { kind: "line", dx: -60, dy: 0 },
        { kind: "line", dx: 0, dy: -60 },
        { kind: "line", dx: 60, dy: 0 },
        { kind: "style", fill1: 2 },
        { kind: "line", dx: 60, dy: 0 },
        { kind: "line", dx: 0, dy: 60 },
        { kind: "line", dx: -60, dy: 0 },
      ],
    },
    {
      kind: "shape",
      version: 4,
      id: 3,
      bounds: [-66, -66, 66, 6],
      edgeBounds: [-60, -60, 60, 0],
      fills: [{ kind: "solid", rgba: [137, 216, 137, 255] }],
      lines: [{ width: 12, rgba: [52, 52, 51, 255], cap: 1, join: 2, miterLimit: 3 }],
      records: [
        { kind: "style", moveTo: [-60, 0], fill0: 1 },
        { kind: "line", dx: 120, dy: 0 },
        { kind: "style", line: 1 },
        { kind: "curve", cdx: -60, cdy: -120, adx: -60, ady: 120 },
      ],
    },
    {
      kind: "shape",
      version: 1,
      id: 4,
      bounds: [-50, -50, 50, 50],
      fills: [{ kind: "solid", rgba: [255, 0, 0, 255] }],
      lines: [],
      records: [{ kind: "style", moveTo: [-50, -50], fill1: 1 }, ...square(100)],
    },
    {
      kind: "externalImage",
      id: 0x9_0000,
      format: 14,
      width: 8,
      height: 8,
      exportName: "",
      fileName: TEXTURE,
    },
    // The white block of the texture.
    { kind: "subImage", id: 7, imageId: 0, rect: [0, 0, 4, 4] },
    {
      kind: "shape",
      version: 2,
      id: 5,
      bounds: [-20, -20, 20, 20],
      // The 4 pixels span the 40 twips.
      fills: [{ kind: "bitmap", bitmapId: 7, matrix: { scale: 10, tx: -20, ty: -20 } }],
      lines: [],
      records: [{ kind: "style", moveTo: [-20, -20], fill1: 1 }, ...square(40)],
    },
    {
      kind: "editText",
      id: 8,
      bounds: [-40, -40, 400, 800],
      fontClass: "$NormalFont",
      height: 720,
      rgba: [0xd9, 0xb4, 0x95, 0xff],
      leading: 40,
      text: "?\r",
    },
    {
      kind: "sprite",
      id: 10,
      tags: [
        { kind: "place", depth: 1, charId: 3, matrix: { scale: 0.5, tx: 40, ty: -10 } },
        { kind: "show" },
      ],
    },
    {
      kind: "sprite",
      id: 20,
      tags: [
        { kind: "label", name: "RoadSign" },
        { kind: "place", depth: 1, charId: 1 },
        { kind: "show" },
        // Frame 1 repeats frame 0.
        { kind: "show" },
        { kind: "label", name: "Whetstone" },
        { kind: "remove", depth: 1 },
        {
          kind: "place",
          version: 3,
          depth: 1,
          charId: 2,
          matrix: { tx: 10, ty: -20 },
          blendMode: 1,
        },
        { kind: "show" },
        { kind: "label", name: "ArmorRepairTable" },
        { kind: "remove", depth: 1 },
        { kind: "place", depth: 1, charId: 4, clipDepth: 2 },
        { kind: "place", depth: 2, charId: 10, name: "mcInner" },
        { kind: "place", depth: 3, charId: 1, matrix: { scale: 0.25 } },
        { kind: "show" },
        { kind: "label", name: "Entrance" },
        { kind: "remove", depth: 1 },
        { kind: "remove", depth: 2 },
        { kind: "remove", depth: 3 },
        // The game's Enemy tint.
        {
          kind: "place",
          depth: 1,
          charId: 5,
          colourTransform: { multiply: [79, 79, 79, 256], add: [176, 0, 0, 0] },
        },
        { kind: "show" },
        { kind: "label", name: "QuestReturn" },
        { kind: "remove", depth: 1 },
        // The game's QuestReturn values.
        {
          kind: "place",
          version: 3,
          depth: 1,
          charId: 8,
          matrix: { scale: 0.5 },
          filters: [
            {
              rgba: [0x33, 0x33, 0x33, 0xff],
              blurX: 2,
              blurY: 2,
              angle: 0.785385,
              distance: 0,
              strength: 20,
              passes: 1,
            },
          ],
        },
        { kind: "show" },
        // The frame the hollow tree takes (tools/extract/collectible-symbols.ts).
        { kind: "label", name: "Container" },
        { kind: "remove", depth: 1 },
        { kind: "place", depth: 1, charId: 1, matrix: { scale: 0.5 } },
        { kind: "show" },
      ],
    },
  ],
  symbols: [
    [0, "fixture.MapMenu"],
    [20, PIN_SPRITE_CLASS],
  ],
};

/** The fixture movie with a world view: the texture as the backdrop, a hub of the square with a hole at two frames. */
export const FIXTURE_WORLD_MOVIE: MovieFixture = {
  ...FIXTURE_MOVIE,
  characters: [
    ...FIXTURE_MOVIE.characters.map((character) =>
      character.kind === "sprite" && character.id === 20
        ? {
            ...character,
            tags: [
              ...character.tags,
              ...[
                ["Herb", 3],
                ["Blacksmith", 8],
                ["Archmaster", 2],
                ["Shopkeeper", 5],
                ["Innkeeper", 3],
                ["Herbalist", 3],
              ].flatMap(([name, id]) => [
                { kind: "remove" as const, depth: 1 },
                { kind: "label" as const, name: String(name) },
                { kind: "place" as const, depth: 1, charId: Number(id) },
                { kind: "show" as const },
              ]),
            ],
          }
        : character,
    ),
    {
      kind: "externalImage",
      id: 30,
      format: 14,
      width: 8,
      height: 8,
      exportName: "",
      fileName: TEXTURE,
    },
    {
      kind: "shape",
      version: 2,
      id: 31,
      bounds: [-8000, -8000, 8000, -7600],
      fills: [
        { kind: "bitmap", bitmapId: 7, matrix: { scale: 4000, scaleY: 100, tx: -8000, ty: -8000 } },
      ],
      lines: [],
      records: [
        { kind: "style", moveTo: [-8000, -8000], fill1: 1 },
        { kind: "line", dx: 16000, dy: 0 },
        { kind: "line", dx: 0, dy: 400 },
        { kind: "line", dx: -16000, dy: 0 },
        { kind: "line", dx: 0, dy: -400 },
      ],
    },
    {
      kind: "sprite",
      id: 32,
      tags: [
        // 8 pixels of 20 twips at 100 times: 800 stage px.
        { kind: "place", depth: 1, charId: 30, matrix: { scale: 100, tx: -8000, ty: -8000 } },
        { kind: "place", depth: 9, charId: 31 },
        { kind: "show" },
      ],
    },
    {
      kind: "sprite",
      id: 33,
      tags: [
        { kind: "label", name: "active" },
        { kind: "place", depth: 1, charId: 1, matrix: { scale: 6 } },
        { kind: "show" },
        { kind: "label", name: "inactive" },
        { kind: "remove", depth: 1 },
        {
          kind: "place",
          depth: 1,
          charId: 1,
          matrix: { scale: 6 },
          colourTransform: { multiply: [179, 179, 179, 256], add: [0, 0, 0, 0] },
        },
        { kind: "show" },
      ],
    },
    {
      kind: "editText",
      id: 34,
      bounds: [0, 0, 4000, 800],
      fontClass: "$NormalFont",
      height: 520,
      rgba: [0xf3, 0xe7, 0xd6, 0xff],
      leading: 40,
      text: "?",
    },
    {
      kind: "sprite",
      id: 35,
      tags: [
        {
          kind: "place",
          version: 3,
          depth: 1,
          charId: 33,
          name: "mcIcon",
          filters: [
            {
              rgba: [0x16, 0x12, 0x10, 0xff],
              blurX: 8,
              blurY: 8,
              angle: 0,
              distance: 1,
              strength: 1,
              passes: 1,
            },
          ],
        },
        { kind: "place", depth: 2, charId: 34, name: "tfLabel", matrix: { tx: 800, ty: -400 } },
        { kind: "show" },
      ],
    },
    {
      kind: "sprite",
      id: 36,
      tags: [
        { kind: "place", depth: 1, charId: 32, name: "mcUniverseMapImage" },
        {
          kind: "place",
          depth: 2,
          charId: 35,
          name: "mcFixtureLand",
          matrix: { tx: -2000, ty: 1000 },
        },
        { kind: "show" },
      ],
    },
  ],
  symbols: [
    ...FIXTURE_MOVIE.symbols,
    [32, BACKDROP_CLASS],
    [35, `${HUB_CLASS_PREFIX}FixtureLand`],
    [36, UNIVERSE_CLASS],
  ],
};

/** The font movie: one font whose one glyph, `?`, is a rectangle, the atlas's own glyph. */
/**
 * The dialogue movie: an `ActionIcon` sprite whose `NoIcon` frame shows only the backdrop square and
 * whose `CardGame` frame adds an orange rectangle, the Gwent player's stand-in (docs/ui.md 7.4).
 */
export const FIXTURE_DIALOG_MOVIE: MovieFixture = {
  frame: [0, 0, 2000, 1000],
  frameRate: 24,
  characters: [
    {
      kind: "shape",
      version: 1,
      id: 1,
      bounds: [-300, -300, 300, 300],
      fills: [{ kind: "solid", rgba: [240, 205, 165, 255] }],
      lines: [],
      records: [{ kind: "style", moveTo: [-300, -300], fill1: 1 }, ...square(600)],
    },
    {
      kind: "shape",
      version: 1,
      id: 2,
      bounds: [-200, -400, 200, 400],
      fills: [{ kind: "solid", rgba: [255, 153, 0, 255] }],
      lines: [],
      records: [
        { kind: "style", moveTo: [-200, -400], fill1: 1 },
        { kind: "line", dx: 400, dy: 0 },
        { kind: "line", dx: 0, dy: 800 },
        { kind: "line", dx: -400, dy: 0 },
        { kind: "line", dx: 0, dy: -800 },
      ],
    },
    {
      kind: "sprite",
      id: 3,
      tags: [
        { kind: "label", name: "NoIcon" },
        { kind: "place", depth: 1, charId: 1 },
        { kind: "show" },
        { kind: "label", name: "CardGame" },
        { kind: "place", depth: 3, charId: 2 },
        { kind: "show" },
      ],
    },
  ],
  symbols: [[3, "ActionIcon"]],
};

export const FIXTURE_FONT_MOVIE: MovieFixture = {
  frame: [0, 0, 2000, 1000],
  frameRate: 24,
  characters: [
    {
      kind: "font",
      id: 1,
      name: "Fixture Sans",
      ascent: 18432,
      descent: 4096,
      glyphs: [
        {
          code: 63,
          advance: 10240,
          records: [
            { kind: "style", moveTo: [2048, -16384], fill1: 1 },
            { kind: "line", dx: 8192, dy: 0 },
            { kind: "line", dx: 0, dy: 16384 },
            { kind: "line", dx: -8192, dy: 0 },
            { kind: "line", dx: 0, dy: -16384 },
          ],
        },
      ],
    },
  ],
  symbols: [],
};

/** The fixture texture: 8 × 8 pixels, the top-left 4 × 4 white, the rest black, all opaque. */
export const FIXTURE_TEXTURE: SwfTexture = {
  linkageName: TEXTURE,
  width: 8,
  height: 8,
  rgba: new Uint8Array(8 * 8 * 4).map((_, index) =>
    index % 4 === 3 || (Math.floor(index / 32) < 4 && index % 32 < 16) ? 255 : 0,
  ),
};

const blocks = encodeSolidBlocks({ path: TEXTURE, ...FIXTURE_TEXTURE });

/**
 * The texture chunk's tail: an unread u32, one mip (width, height, pitch,
 * size and one more u32), then its DXT5 blocks in row order.
 */
const textureTail = Uint8Array.from([
  ...u32(0),
  ...u32(1),
  ...[FIXTURE_TEXTURE.width, FIXTURE_TEXTURE.height, 32, blocks.length, 0].flatMap(u32),
  ...blocks,
]);

/** The world map movie resource of `movie`: its `CSwfResource` chunk, then the texture's chunk unless `texture` is false. */
export const pinMovieResource = (movie = FIXTURE_MOVIE, texture = true): Uint8Array =>
  writeResource({
    chunks: [
      {
        className: "CSwfResource",
        properties: [prop("linkageName", "String", "panel-worldmap{fixture}.gfx")],
        tail: writeSwfTail(writeMovie(movie)),
      },
      ...(texture
        ? [
            {
              className: "CSwfTexture",
              properties: [
                prop("linkageName", "String", TEXTURE),
                prop("width", "Uint32", FIXTURE_TEXTURE.width),
                prop("height", "Uint32", FIXTURE_TEXTURE.height),
                prop("compression", "ETextureCompression", "TCM_DXTAlpha"),
              ],
              tail: textureTail,
            },
          ]
        : []),
    ],
  });

const FONTS = [
  `<fonts fontlib="gfxfontlib">`,
  `<lang name="EN" fontlib="${FONT_MOVIE}">`,
  `<NormalFont font="Fixture Sans"/>`,
  `</lang>`,
  `</fonts>`,
].join("\n");

/**
 * The world map movie with its texture, `fonts.xml` and the English font
 * movie, all in `startup.bundle`: a new bundle would change the bundle list
 * that other tests compare.
 */
export const pinSymbolsPart: FixturePart = {
  resources: [
    {
      bundle: "startup.bundle",
      path: PIN_MOVIE,
      compression: 1,
      bytes: pinMovieResource(FIXTURE_WORLD_MOVIE),
    },
    {
      bundle: "startup.bundle",
      path: HUD_DIALOG_MOVIE,
      compression: 1,
      bytes: pinMovieResource(FIXTURE_DIALOG_MOVIE, false),
    },
    {
      bundle: "startup.bundle",
      path: FONTS_XML,
      compression: 1,
      bytes: new TextEncoder().encode(FONTS),
    },
    {
      bundle: "startup.bundle",
      path: FONT_MOVIE,
      compression: 1,
      bytes: writeResource({
        chunks: [
          {
            className: "CSwfResource",
            properties: [prop("linkageName", "String", "fonts_en{fixture}.gfx")],
            // SWF 15, as the game's font movie is.
            tail: writeSwfTail(writeMovie(FIXTURE_FONT_MOVIE), { version: 15 }),
          },
        ],
      }),
    },
  ],
  textures: [],
  strings: [],
};
