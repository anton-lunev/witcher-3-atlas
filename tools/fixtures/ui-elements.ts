import { UI_MOVIES } from "../extract/ui-elements.ts";
import type { FixturePart } from "./build.ts";
import { FIXTURE_MOVIE } from "./pin-symbols.ts";
import { type FixtureCharacter, type MovieFixture, writeMovie, writeSwfTail } from "./write-swf.ts";
import { prop, writeResource } from "./write-resource.ts";

/** The character of `FIXTURE_MOVIE` with this id. */
function pinCharacter(id: number): FixtureCharacter {
  const character = FIXTURE_MOVIE.characters.find((each) => each.id === id);
  if (character === undefined) {
    throw new Error(`the pin fixture movie has no character ${id}`);
  }
  return character;
}

/** The shape of `FIXTURE_MOVIE` with this id. */
function pinShape(id: number): Extract<FixtureCharacter, { readonly kind: "shape" }> {
  const character = pinCharacter(id);
  if (character.kind !== "shape") {
    throw new Error(`the pin fixture movie's character ${id} is not a shape`);
  }
  return character;
}

/**
 * The fixture interface movie: a text input of the atlas's own drawing (the
 * pin fixture's square with a hole as its border, a translucent square as its
 * fill, the pin fixture's text field), not game artwork, and the border alone in
 * a sprite with a scaling grid round its hole, its declared bounds 20 twips
 * wider than its points on each side, as a stroke's widen them, over the
 * translucent square at 2.2 times its size, which reaches 10 twips past the
 * border. The root places the input at half size and the gridded sprite at
 * twice the width. Coordinates are in twips.
 */
export const FIXTURE_UI_MOVIE: MovieFixture = {
  frame: [0, 0, 2000, 1000],
  frameRate: 24,
  characters: [
    pinCharacter(1),
    {
      kind: "shape",
      version: 3,
      id: 2,
      bounds: [-50, -50, 50, 50],
      fills: [{ kind: "solid", rgba: [0x0e, 0x0d, 0x0c, 0xe5] }],
      lines: [],
      records: [
        { kind: "style", moveTo: [-50, -50], fill1: 1 },
        { kind: "line", dx: 100, dy: 0 },
        { kind: "line", dx: 0, dy: 100 },
        { kind: "line", dx: -100, dy: 0 },
        { kind: "line", dx: 0, dy: -100 },
      ],
    },
    { ...pinCharacter(8), id: 3 },
    { ...pinShape(1), id: 4, bounds: [-120, -120, 120, 120] },
    {
      kind: "sprite",
      id: 10,
      tags: [
        { kind: "place", depth: 1, charId: 2, name: "mcFill" },
        { kind: "place", depth: 2, charId: 1, name: "mcBorder" },
        { kind: "place", depth: 3, charId: 3, name: "tfText" },
        { kind: "show" },
      ],
    },
    {
      kind: "sprite",
      id: 11,
      tags: [
        { kind: "place", depth: 1, charId: 2, name: "mcShade", matrix: { scale: 2.2 } },
        { kind: "place", depth: 2, charId: 4, name: "mcRing" },
        { kind: "show" },
      ],
    },
  ],
  symbols: [[10, "MC_TextInput"]],
  scalingGrids: [[11, [-40, -40, 40, 40]]],
  root: [
    { kind: "place", depth: 1, charId: 10, name: "mcInput", matrix: { scale: 0.5 } },
    { kind: "place", depth: 2, charId: 11, name: "mcSliced", matrix: { scale: 2, scaleY: 1 } },
  ],
};

/**
 * The interface movie at `UI_MOVIES.overlay` in `startup.bundle`, as one
 * `CSwfResource` chunk. It is not one of `FIXTURE_PARTS`: the tests that
 * need it build their own game.
 */
export const uiElementsPart: FixturePart = {
  resources: [
    {
      bundle: "startup.bundle",
      path: UI_MOVIES.overlay,
      compression: 1,
      bytes: writeResource({
        chunks: [
          {
            className: "CSwfResource",
            properties: [prop("linkageName", "String", "panel-overlay{fixture}.gfx")],
            tail: writeSwfTail(writeMovie(FIXTURE_UI_MOVIE), { version: 15 }),
          },
        ],
      }),
    },
  ],
  textures: [],
  strings: [],
};
