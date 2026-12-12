// The bestiary's art (docs/data-sources.md, Bestiary): each entry's `image` names a 64 × 64 icon
// and a journal picture, decoded from the texture cache and written as lossy WebP under `data/bestiary/`.
import { join } from "node:path";
import sharp from "sharp";
import { Schema } from "effect";
import { BestiaryArtFile } from "../../src/data/schema.ts";
import { contentHash, writeHashed } from "../hash.ts";
import { TILE_QUALITY } from "../tiles/build.ts";
import type { BestiaryCreature } from "./bestiary.ts";
import type { ExtractContext } from "./run.ts";
import type { DecodedTexture, TextureCache, TextureEntry } from "./textures.ts";

export const BESTIARY_ART_FOLDER = "bestiary";
// `preparationMenu.ws` builds the icon as `icons/monsters/` + `GetImage()`; the picture is `GetImage()` itself.
export const ICON_FOLDER = "gameplay/gui_new/icons/monsters/";
export const PICTURE_FOLDER = "gameplay/gui_new/textures/journal/bestiary/";

const ADD_ON_DATA: Readonly<Record<BestiaryCreature["expansion"], string>> = {
  base: "",
  "hearts-of-stone": "dlc/ep1/data/",
  "blood-and-wine": "dlc/bob/data/",
};

const decodeArtFile = Schema.decodeSync(BestiaryArtFile);

// docs/data-sources.md, Bestiary, Art: the thresholds of a blank texture, in brightness over black.
export const BLANK_BRIGHTNESS = 20;
export const BLANK_SPREAD = 8;

// Why the texture shows nothing on the page's dark panels, or undefined when it shows something:
// its brightest 1 % stays dark, as in Pixies' black silhouette, or its brightness is flat.
export function blankArt(rgba: Uint8Array): string | undefined {
  const pixels = Math.floor(rgba.length / 4);
  const counts = new Array<number>(256).fill(0);
  for (let index = 0; index < pixels * 4; index += 4) {
    const luma =
      0.2126 * (rgba[index] ?? 0) +
      0.7152 * (rgba[index + 1] ?? 0) +
      0.0722 * (rgba[index + 2] ?? 0);
    const shown = Math.round((luma * (rgba[index + 3] ?? 0)) / 255);
    counts[shown] = (counts[shown] ?? 0) + 1;
  }
  const percentile = (share: number): number => {
    let seen = 0;
    for (const [brightness, count] of counts.entries()) {
      seen += count;
      if (seen > share * pixels) return brightness;
    }
    return 0;
  };
  const low = percentile(0.01);
  const high = percentile(0.99);
  if (high < BLANK_BRIGHTNESS) return `blank: its brightest 1 % reaches ${high} over black`;
  if (high - low < BLANK_SPREAD) return `blank: one flat brightness, ${low} to ${high} over black`;
  return undefined;
}

export interface BestiaryArt {
  readonly icon: BestiaryArtFile | undefined;
  readonly picture: BestiaryArtFile | undefined;
}

// The texture of `image` in `folder`: in the creature's own add-on first, then the base game, then any add-on.
export function artEntry(
  textures: TextureCache,
  folder: string,
  creature: Pick<BestiaryCreature, "image" | "expansion">,
): TextureEntry | undefined {
  if (creature.image === undefined) return undefined;
  const path = `${folder}${creature.image.replaceAll("\\", "/").toLowerCase()}`;
  const prefixes = [ADD_ON_DATA[creature.expansion], ...Object.values(ADD_ON_DATA)];
  for (const prefix of prefixes) {
    const entry = textures.find(`${prefix}${path}`);
    if (entry !== undefined) return entry;
  }
  return undefined;
}

// Writes each creature's icon and picture; a texture two entries share is written once.
// Adds the `bestiary-art` coverage row and an unresolved row per missing, blank or undecodable texture.
export async function writeBestiaryArt(
  context: Pick<ExtractContext, "textures" | "coverage" | "dataDir">,
  creatures: ReadonlyArray<BestiaryCreature>,
): Promise<ReadonlyMap<string, BestiaryArt>> {
  const { textures, coverage } = context;
  const byTexture = new Map<string, BestiaryArtFile | undefined>();
  const byContent = new Map<string, BestiaryArtFile>();
  const blankTextures = new Map<string, string>();
  let named = 0;
  let missing = 0;
  let blank = 0;
  let written = 0;
  const encode = async (
    bitmap: DecodedTexture,
    folder: string,
    path: string,
  ): Promise<BestiaryArtFile> => {
    const bytes = new Uint8Array(
      await sharp(bitmap.rgba, {
        raw: { width: bitmap.width, height: bitmap.height, channels: 4 },
      })
        .webp({ quality: TILE_QUALITY, alphaQuality: 100 })
        .toBuffer(),
    );
    const hash = contentHash(bytes);
    const known = byContent.get(hash);
    if (known !== undefined) return known;
    const kind = folder === ICON_FOLDER ? "icon" : "picture";
    const stem = `${(path.split("/").at(-1) ?? "art").replace(/\.[^.]*$/, "")}_${kind}`
      .toLowerCase()
      .replaceAll(/[^a-z0-9_-]/g, "_");
    const name = writeHashed(join(context.dataDir, BESTIARY_ART_FOLDER), stem, "webp", bytes);
    const file = decodeArtFile(`data/${BESTIARY_ART_FOLDER}/${name}`);
    byContent.set(hash, file);
    return file;
  };
  const write = async (
    creature: BestiaryCreature,
    folder: string,
  ): Promise<BestiaryArtFile | undefined> => {
    if (creature.image === undefined) return undefined;
    named++;
    const entry = artEntry(textures, folder, creature);
    if (entry === undefined) {
      missing++;
      coverage.unresolved({
        kind: "bestiary-art",
        reference: creature.tag,
        reason: `${folder}${creature.image} is not in the texture cache`,
      });
      return undefined;
    }
    if (!byTexture.has(entry.path)) {
      let file: BestiaryArtFile | undefined;
      try {
        const bitmap = textures.decode(entry);
        const empty = blankArt(bitmap.rgba);
        if (empty === undefined) file = await encode(bitmap, folder, entry.path);
        else blankTextures.set(entry.path, empty);
      } catch (error) {
        coverage.unresolved({
          kind: "bestiary-art",
          reference: creature.tag,
          reason: `${entry.path}: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
      byTexture.set(entry.path, file);
    }
    const empty = blankTextures.get(entry.path);
    if (empty !== undefined) {
      blank++;
      coverage.unresolved({
        kind: "bestiary-art",
        reference: creature.tag,
        reason: `${entry.path}: ${empty}`,
      });
      return undefined;
    }
    const file = byTexture.get(entry.path);
    if (file !== undefined) written++;
    return file;
  };
  const art = new Map<string, BestiaryArt>();
  for (const creature of creatures) {
    const icon = await write(creature, ICON_FOLDER);
    const picture = await write(creature, PICTURE_FOLDER);
    art.set(creature.guid, { icon, picture });
  }
  coverage.source({
    family: "bestiary-art",
    found: named,
    emitted: written,
    skipped: [
      { reason: "not in the texture cache", count: missing },
      { reason: "blank", count: blank },
      { reason: "not decodable", count: named - missing - blank - written },
    ],
  });
  return art;
}
