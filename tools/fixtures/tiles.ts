import { TEXTURE_FORMAT_DXT5 } from "../extract/textures.ts";
import type { FixturePart } from "./build.ts";
import type { TextureFixture } from "./write-texture-cache.ts";

// The settings reader keeps this path private.
const SETTINGS_TABLE = "gameplay/globals/minimap_settings.csv";
const MAPS = "gameplay/gui_new/maps/fixture_land";
const MINIMAPS = "gameplay/gui_new/minimaps/fixture_land";
const SIZE = 64;

/** The header and two rows of the settings table: the `none` row and Fixture Land's. */
const TABLE_LINES = [
  "map name;world size;tile number;minimap texture size;interior texture size;world map texture size;worldmap min lod;worldmap max lod;minimap texture extension;interior texture extension;world map extension (UNUSED!);vminx;vmaxx;vminy;vmaxy;sminx;smaxx;sminy;smaxy;minzoom;maxzoom;zoom12;zoom23;zoom34;gradient scale;preview_available;map area;",
  "none;0.0;0.0;0.0;0.0;0.0;0;0;<whatever>;<whatever>;<whatever>;0;0;0;0;0;0;0;0;0;0;-1;-1;-1;1;0;AN_Undefined;",
  "fixture_land;512.0;2.0;64.0;2048.0;64.0;0;1;<jpg>;<png>;<png>;-1024;1024;-1024;1024;-1024;1024;-1024;1024;1;8;1;2;4;0.5;1;AN_FixtureLand;",
];

type Colour = readonly [number, number, number, number];
const WHITE: Colour = [255, 255, 255, 255];
const RED: Colour = [255, 0, 0, 255];
const GREEN: Colour = [0, 255, 0, 255];
const BLUE: Colour = [0, 0, 255, 255];
const YELLOW: Colour = [255, 255, 0, 255];
const MAGENTA: Colour = [255, 0, 255, 255];
const CYAN: Colour = [0, 255, 255, 255];
const CLEAR: Colour = [0, 0, 0, 0];

/** A 64 × 64 texture at `path`: `west` on the west half, `east` on the east half. */
const texture = (path: string, west: Colour, east: Colour = west): TextureFixture => {
  const rgba = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      rgba.set(x < SIZE / 2 ? west : east, (y * SIZE + x) * 4);
    }
  }
  return { path, width: SIZE, height: SIZE, format: TEXTURE_FORMAT_DXT5, rgba };
};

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
      path: SETTINGS_TABLE,
      compression: 1,
      bytes: new TextEncoder().encode(TABLE_LINES.map((line) => `${line}\r\n`).join("")),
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
