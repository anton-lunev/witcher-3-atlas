import { Schema } from "effect";
import { BEEHIVE, HOLLOW_TREE } from "./collectibles.ts";
import { PinSymbol } from "./model.ts";
import type { PinSymbolSet } from "./pin-symbols.ts";
import { bitmapKey } from "./pin-symbols.ts";
import type { CoverageCollector } from "./report.ts";
import type { SvgBitmap } from "./svg.ts";
import type { TextureCache } from "./textures.ts";

/** The game's map pin a hollow tree is drawn with: the world map movie's container frame. */
export const HOLLOW_TREE_FRAME = "Container";

/**
 * The honeycomb's inventory icon, the `icon_path` of the item `Honeycomb` in
 * `gameplay/items/def_item_edibles.xml`, under `gameplay/gui_new/`. The game has no map
 * pin for a beehive, so the atlas draws the item it gives (docs/data-sources.md, Collectibles).
 */
export const HONEYCOMB_ICON = "gameplay/gui_new/icons/inventory/food/food_honeycomb_64x64.png";

/** The icon's larger side on the pin sprite, twips: as tall as the game's larger pins (docs/ui.md section 7.1). */
export const ICON_TWIPS = 320;

const decodeSymbol = Schema.decodeSync(PinSymbol);
const encodeSymbol = Schema.encodeSync(PinSymbol);
const tenth = (value: number): number => Math.round(value * 10) / 10;

/** A symbol that draws `bitmap` centred on the anchor, its larger side `ICON_TWIPS` long. */
export function iconSymbol(id: string, bitmap: SvgBitmap) {
  const scale = ICON_TWIPS / Math.max(bitmap.width, bitmap.height);
  const halfWidth = tenth((bitmap.width * scale) / 2);
  const halfHeight = tenth((bitmap.height * scale) / 2);
  return decodeSymbol({
    id,
    frame: 0,
    viewBox: [
      -Math.ceil(halfWidth),
      -Math.ceil(halfHeight),
      2 * Math.ceil(halfWidth),
      2 * Math.ceil(halfHeight),
    ],
    layers: [
      {
        _tag: "Image",
        bitmap: bitmapKey(bitmap),
        width: bitmap.width,
        height: bitmap.height,
        matrix: [scale, 0, 0, scale, -halfWidth, -halfHeight],
        clip: `M${-halfWidth} ${-halfHeight}L${halfWidth} ${-halfHeight}L${halfWidth} ${halfHeight}L${-halfWidth} ${halfHeight}Z`,
        smooth: true,
      },
    ],
  });
}

/**
 * The symbols of the collectibles among `pinTypes`, which the world map movie lacks:
 * a hollow tree as the movie's `HOLLOW_TREE_FRAME`, a beehive as `HONEYCOMB_ICON` from
 * `textures`. A source the game lacks is an unresolved row, and the type is drawn as a badge.
 */
export function collectibleSymbols(
  set: PinSymbolSet,
  textures: TextureCache,
  pinTypes: ReadonlySet<string>,
  coverage: CoverageCollector,
): PinSymbolSet {
  const symbols: Array<PinSymbol> = [];
  const bitmaps = new Map<string, SvgBitmap>();
  if (pinTypes.has(HOLLOW_TREE)) {
    const container = set.symbols.find((symbol) => symbol.id === HOLLOW_TREE_FRAME);
    if (container === undefined) {
      coverage.unresolved({
        kind: "pin-symbol",
        reference: HOLLOW_TREE,
        reason: `the movie has no ${HOLLOW_TREE_FRAME} frame; drawn as a badge`,
      });
    } else {
      symbols.push(decodeSymbol({ ...encodeSymbol(container), id: HOLLOW_TREE }));
    }
  }
  if (pinTypes.has(BEEHIVE)) {
    const entry = textures.find(HONEYCOMB_ICON);
    if (entry === undefined) {
      coverage.unresolved({
        kind: "pin-symbol",
        reference: BEEHIVE,
        reason: `${HONEYCOMB_ICON} is not in the texture cache; drawn as a badge`,
      });
    } else {
      const bitmap = textures.decode(entry);
      const symbol = iconSymbol(BEEHIVE, bitmap);
      bitmaps.set(bitmapKey(bitmap), bitmap);
      symbols.push(symbol);
    }
  }
  return { symbols, skipped: [], bitmaps };
}
