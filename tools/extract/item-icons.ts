// The item icons (docs/data-sources.md, Item icons): the inventory picture an item definition's
// `icon_path` names, decoded from the texture cache and written as one lossy WebP per picture
// under `data/items/`, named by its content hash.
import { join } from "node:path";
import sharp from "sharp";
import { Schema } from "effect";
import { ItemIconFile } from "../../src/data/schema.ts";
import { contentHash, writeHashed } from "../hash.ts";
import { TILE_QUALITY } from "../tiles/build.ts";
import type { ItemDraft } from "./loot.ts";
import { normalizeDepotPath } from "./game.ts";
import type { ExtractContext } from "./run.ts";
import type { TextureCache, TextureEntry } from "./textures.ts";

/** The folder `icon_path` is relative to (`GetItemIconPathByName`, `inventoryComponent.ws`). */
export const ITEM_ICON_ROOT = "gameplay/gui_new/";
/** The folder of the icons under the data folder, and under the published `data/`. */
export const ITEM_ICON_FOLDER = "items";

const ADD_ON = /^dlc\/[^/]+\/data\//;
const decodeIconFile = Schema.decodeSync(ItemIconFile);

/**
 * The texture `definition` names: `icon_path` under `ITEM_ICON_ROOT` as the base game holds it,
 * then in the folder of the add-on that defines the item, then in any add-on's folder, the
 * path lower-cased and in forward slashes as the texture cache keys it.
 */
export function iconEntry(
  textures: TextureCache,
  definition: NonNullable<ItemDraft["definition"]>,
  addOnPaths: ReadonlyMap<string, TextureEntry>,
): TextureEntry | undefined {
  if (definition.icon === undefined) return undefined;
  const path = `${ITEM_ICON_ROOT}${normalizeDepotPath(definition.icon)}`;
  return (
    textures.find(path) ??
    (definition.folder === "" ? undefined : textures.find(`${definition.folder}${path}`)) ??
    addOnPaths.get(path)
  );
}

/** The add-on icons by their path without the add-on folder; the first add-on in path order wins. */
export function addOnIcons(textures: TextureCache): ReadonlyMap<string, TextureEntry> {
  const byPath = new Map<string, TextureEntry>();
  const entries = textures.entries
    .filter((entry) => ADD_ON.test(entry.path) && entry.path.includes(`/${ITEM_ICON_ROOT}`))
    .toSorted((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  for (const entry of entries) {
    const path = entry.path.replace(ADD_ON, "");
    if (!byPath.has(path)) byPath.set(path, entry);
  }
  return byPath;
}

/**
 * Writes the icon of each item of `items` that has one and returns the files by item name.
 * A picture two items share is written once; two pictures with the same pixels are one file.
 * Adds the `item-icons` coverage row and an unresolved row per item whose `icon_path` names
 * no texture or a texture the cache cannot decode.
 */
export async function writeItemIcons(
  context: ExtractContext,
  items: ReadonlyArray<ItemDraft>,
): Promise<ReadonlyMap<string, ItemIconFile>> {
  const { textures, coverage } = context;
  const addOns = addOnIcons(textures);
  const byTexture = new Map<string, ItemIconFile | undefined>();
  const byContent = new Map<string, ItemIconFile>();
  const icons = new Map<string, ItemIconFile>();
  let named = 0;
  let missing = 0;
  for (const item of items.toSorted((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    const definition = item.definition;
    if (definition?.icon === undefined) continue;
    named++;
    const entry = iconEntry(textures, definition, addOns);
    if (entry === undefined) {
      missing++;
      coverage.unresolved({
        kind: "item-icon",
        reference: item.name,
        reason: `${definition.icon} is not in the texture cache`,
      });
      continue;
    }
    if (!byTexture.has(entry.path)) {
      let file: ItemIconFile | undefined;
      try {
        const bitmap = textures.decode(entry);
        const bytes = new Uint8Array(
          await sharp(bitmap.rgba, {
            raw: { width: bitmap.width, height: bitmap.height, channels: 4 },
          })
            .webp({ quality: TILE_QUALITY, alphaQuality: 100 })
            .toBuffer(),
        );
        const hash = contentHash(bytes);
        file = byContent.get(hash);
        if (file === undefined) {
          const stem = (entry.path.split("/").at(-1) ?? "icon")
            .replace(/\.[^.]*$/, "")
            .replaceAll(/[^a-z0-9_-]/g, "_");
          const name = writeHashed(join(context.dataDir, ITEM_ICON_FOLDER), stem, "webp", bytes);
          file = decodeIconFile(`data/${ITEM_ICON_FOLDER}/${name}`);
          byContent.set(hash, file);
        }
      } catch (error) {
        coverage.unresolved({
          kind: "item-icon",
          reference: item.name,
          reason: `${entry.path}: ${error instanceof Error ? error.message : String(error)}`,
        });
      }
      byTexture.set(entry.path, file);
    }
    const file = byTexture.get(entry.path);
    if (file === undefined) continue;
    icons.set(item.name, file);
  }
  coverage.source({
    family: "item-icons",
    found: named,
    emitted: icons.size,
    skipped: [
      { reason: "not in the texture cache", count: missing },
      { reason: "not decodable", count: named - missing - icons.size },
    ],
  });
  return icons;
}
