import { MAP_SETTINGS_TABLE } from "../extract/map-settings.ts";
import { TEXTURE_FORMAT_DXT5 } from "../extract/textures.ts";
import type { FixturePart } from "./build.ts";
import type { TextureFixture } from "./write-texture-cache.ts";

const MAPS = "gameplay/gui_new/maps/fixture_land";
const MINIMAPS = "gameplay/gui_new/minimaps/fixture_land";
const SIZE = 64;

/** The header and two rows of the settings table: the `none` row and Fixture Land's. */
const TABLE_LINES = [
  "map name;world size;tile number;minimap texture size;interior texture size;world map texture size;worldmap min lod;worldmap max lod;minimap texture extension;interior texture extension;world map extension (UNUSED!);vminx;vmaxx;vminy;vmaxy;sminx;smaxx;sminy;smaxy;minzoom;maxzoom;zoom12;zoom23;zoom34;gradient scale;preview_available;map area;",
  "none;0.0;0.0;0.0;0.0;0.0;0;0;<whatever>;<whatever>;<whatever>;0;0;0;0;0;0;0;0;0;0;-1;-1;-1;1;0;AN_Undefined;",
  "fixture_land;512.0;2.0;64.0;2048.0;64.0;0;1;<jpg>;<png>;<png>;-1024;1024;-1024;1024;-1024;1024;-1024;1024;1;8;1;2;4;0.5;1;AN_FixtureLand;",
];

/** The fixture's settings table: each line ends with CRLF. */
export const MAP_SETTINGS_TEXT = TABLE_LINES.map((line) => `${line}\r\n`).join("");

/** R, G, B, A, each 0 or 255 as the texture writer requires. */
export type Colour = readonly [number, number, number, number];
const WHITE: Colour = [255, 255, 255, 255];
const RED: Colour = [255, 0, 0, 255];
const GREEN: Colour = [0, 255, 0, 255];
const BLUE: Colour = [0, 0, 255, 255];
export const YELLOW: Colour = [255, 255, 0, 255];
export const MAGENTA: Colour = [255, 0, 255, 255];
export const CYAN: Colour = [0, 255, 255, 255];
export const CLEAR: Colour = [0, 0, 0, 0];

/** A square RGBA image of `size` pixels: `west` on the west half, `east` on the east half. */
export function image(west: Colour, east: Colour = west, size = SIZE): Uint8Array {
  const rgba = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      rgba.set(x < size / 2 ? west : east, (y * size + x) * 4);
    }
  }
  return rgba;
}

/** A 64 × 64 texture at `path` of `image(west, east)`. */
export const texture = (path: string, west: Colour, east: Colour = west): TextureFixture => ({
  path,
  width: SIZE,
  height: SIZE,
  format: TEXTURE_FORMAT_DXT5,
  rgba: image(west, east),
});

/**
 * Fixture Land's map: a settings table that makes the world 512 m wide with a
 * 2 × 2 minimap and painted levels 0 and 1, all of 64-pixel tiles. Level 1 of
 * the painted map lacks its south-east tile; the minimap's south-east tile is
 * transparent and its north-east tile half transparent.
 */
export const tilesPart: FixturePart = {
  resources: [
    {
      bundle: "startup.bundle",
      path: MAP_SETTINGS_TABLE,
      compression: 1,
      bytes: new TextEncoder().encode(MAP_SETTINGS_TEXT),
    },
  ],
  textures: [
    texture(`${MAPS}/level0/tile0x0.jpg`, WHITE),
    texture(`${MAPS}/level1/tile0x0.jpg`, RED),
    texture(`${MAPS}/level1/tile1x0.jpg`, GREEN),
    texture(`${MAPS}/level1/tile0x1.jpg`, BLUE),
    texture(`${MINIMAPS}/tile0x0.jpg`, YELLOW),
    texture(`${MINIMAPS}/tile1x0.jpg`, MAGENTA, CLEAR),
    texture(`${MINIMAPS}/tile0x1.jpg`, CYAN),
    texture(`${MINIMAPS}/tile1x1.jpg`, CLEAR),
  ],
  strings: [],
};

export function denseTilesPart(): FixturePart {
  return {
    ...tilesPart,
    resources: tilesPart.resources.map((resource) => ({
      ...resource,
      bytes: new TextEncoder().encode(
        MAP_SETTINGS_TEXT.replace("512.0;2.0;64.0;2048.0;64.0", "512.0;2.0;256.0;2048.0;256.0"),
      ),
    })),
    textures: tilesPart.textures.map((original) => {
      const size = original.width * 4;
      const rgba = new Uint8Array(size * size * 4);
      const overview = original.path === `${MAPS}/level0/tile0x0.jpg`;
      const empty = [0, 0, 0, 255];
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const offset = 4 * (Math.floor(y / 4) * original.width + Math.floor(x / 4));
          const colour = overview
            ? y < size / 2
              ? x < size / 2
                ? BLUE
                : empty
              : x < size / 2
                ? RED
                : GREEN
            : original.rgba.subarray(offset, offset + 4);
          rgba.set(colour, 4 * (y * size + x));
        }
      }
      return { ...original, width: size, height: size, rgba };
    }),
  };
}
