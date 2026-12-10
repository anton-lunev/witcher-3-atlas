// The cards' face art (docs/data-sources.md, Gwent card art): each card's `picture` from the texture
// cache as two lossy WebP files under `data/gwent/`, a small one for lists and the full one for a
// card's details, named by their content hash.
import { join } from "node:path";
import { Schema } from "effect";
import sharp from "sharp";
import { GwentArtFile } from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { CARD_PICTURE_FOLDER, type GwentCatalogue } from "./gwent.ts";
import type { ExtractContext } from "./run.ts";

export const GWENT_ART_FOLDER = "gwent";
/** The list picture's width in pixels: twice the 36 px it is shown at (docs/ui.md section 12, Gwent cards). */
export const SMALL_CARD_WIDTH = 72;
const SMALL_QUALITY = 85;
const LARGE_QUALITY = 80;

const decodeArt = Schema.decodeSync(GwentArtFile);

export interface CardPicture {
  readonly small: GwentArtFile;
  readonly large: GwentArtFile;
}

/**
 * Writes the small and large picture of every card of `catalogue` whose `picture` the texture
 * cache holds, and returns them by card name. Adds the `gwent-art` coverage row and an
 * unresolved row per card whose picture is missing or not decodable.
 */
export async function writeGwentPictures(
  context: Pick<ExtractContext, "textures" | "dataDir" | "coverage">,
  catalogue: GwentCatalogue,
): Promise<ReadonlyMap<string, CardPicture>> {
  const { textures, coverage } = context;
  const folder = join(context.dataDir, GWENT_ART_FOLDER);
  const pictures = new Map<string, CardPicture>();
  const done = new Map<string, CardPicture | undefined>();
  let named = 0;
  const cards = [...catalogue.cards.values()].toSorted((a, b) =>
    a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
  );
  for (const card of cards) {
    if (card.picture === undefined) continue;
    named++;
    const path = `${CARD_PICTURE_FOLDER}${card.picture.toLowerCase()}.png`;
    if (!done.has(path)) {
      const entry = textures.find(path);
      let picture: CardPicture | undefined;
      if (entry === undefined) {
        coverage.unresolved({
          kind: "gwent-art",
          reference: card.name,
          reason: `${path} is not in the texture cache`,
        });
      } else {
        try {
          const bitmap = textures.decode(entry);
          const raw = { width: bitmap.width, height: bitmap.height, channels: 4 as const };
          const stem = card.picture.toLowerCase().replaceAll(/[^a-z0-9_-]/g, "_");
          const large = new Uint8Array(
            await sharp(bitmap.rgba, { raw }).webp({ quality: LARGE_QUALITY }).toBuffer(),
          );
          const small = new Uint8Array(
            await sharp(bitmap.rgba, { raw })
              .resize({ width: SMALL_CARD_WIDTH, kernel: "lanczos3" })
              .webp({ quality: SMALL_QUALITY })
              .toBuffer(),
          );
          picture = {
            small: decodeArt(
              `data/${GWENT_ART_FOLDER}/${writeHashed(folder, `${stem}-small`, "webp", small)}`,
            ),
            large: decodeArt(
              `data/${GWENT_ART_FOLDER}/${writeHashed(folder, stem, "webp", large)}`,
            ),
          };
        } catch (error) {
          coverage.unresolved({
            kind: "gwent-art",
            reference: card.name,
            reason: `${path}: ${error instanceof Error ? error.message : String(error)}`,
          });
        }
      }
      done.set(path, picture);
    }
    const picture = done.get(path);
    if (picture !== undefined) pictures.set(card.name, picture);
  }
  coverage.source({
    family: "gwent-art",
    found: named,
    emitted: pictures.size,
    skipped: [
      { reason: "not in the texture cache or not decodable", count: named - pictures.size },
    ],
  });
  return pictures;
}
