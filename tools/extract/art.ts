// The art files (docs/data-sources.md, Art files): each element of the extractor's model written
// as one file per device pixel ratio under `data/pins/` or `data/ui/`, named by its content hash.
// An element that is one bitmap is written as a lossless WebP or PNG, whichever is smaller; every
// other element as an SVG document (`svg.ts`), a bitmap inside it embedded.
import { join } from "node:path";
import sharp from "sharp";
import type { ArtFile, ArtFiles, PinPicture } from "../../src/data/schema.ts";
import { UI_SYMBOL_NAMES, type UiSymbolName } from "../../src/ui/ui-element-names.ts";
import { writeHashed } from "../hash.ts";
import { TILE_QUALITY } from "../tiles/build.ts";
import type { PinLayer } from "./model.ts";
import { encodePng } from "./png.ts";
import {
  frameDocument,
  frameSize,
  type ImageHref,
  nativeBitmap,
  pureBitmap,
  rasterPicture,
  RATIOS,
  svgDocument,
  TWIPS_PER_PIXEL,
  type SvgBitmap,
  type SvgView,
} from "./svg.ts";

export type ArtFolder = "pins" | "ui";

/** The bytes of `bitmap` as a lossless WebP or a PNG, whichever is smaller, and the extension. */
export async function smallestRaster(
  bitmap: SvgBitmap,
): Promise<{ readonly bytes: Uint8Array; readonly extension: "webp" | "png" }> {
  const png = encodePng(bitmap.rgba, bitmap.width, bitmap.height);
  const webp = new Uint8Array(
    await sharp(bitmap.rgba, { raw: { width: bitmap.width, height: bitmap.height, channels: 4 } })
      .webp({ lossless: true, effort: 6 })
      .toBuffer(),
  );
  return webp.length < png.length
    ? { bytes: webp, extension: "webp" }
    : { bytes: png, extension: "png" };
}

/**
 * Where JPEXS 26.6.0, the reference renderer of docs/ui.md section 11, puts a frame of the pin
 * sprite when it exports one: a picture of the sprite's bounds, 791 × 878 twips, with the pin's
 * anchor 381 and 401 twips from its top left, 2 stage px wider on each side for the drop shadow
 * of the six bitmap and text frames. Every pin picture has this box, so that the components page
 * compares JPEXS's render unresampled (section 11.6) and the map draws the same file.
 */
const JPEXS_PIN_FRAME = { origin: [381, 401], size: [791, 878], margin: 2 } as const;

/** The pin's anchor in its picture at `scale`, in CSS px from the top left. */
export const pinAnchor = (scale: number): readonly [number, number] => {
  const perTwip = scale / TWIPS_PER_PIXEL;
  const [x, y] = JPEXS_PIN_FRAME.origin;
  return [x * perTwip + JPEXS_PIN_FRAME.margin, y * perTwip + JPEXS_PIN_FRAME.margin];
};

/**
 * The view of a pin picture at `scale` and `ratio`: JPEXS's box in whole CSS px, the point
 * `centre` (twips) at the anchor.
 */
export function pinView(
  scale: number,
  ratio: number,
  centre: readonly [number, number] = [0, 0],
): SvgView {
  const perTwip = scale / TWIPS_PER_PIXEL;
  const [width, height] = JPEXS_PIN_FRAME.size.map((twips) =>
    Math.ceil(twips * perTwip + 2 * JPEXS_PIN_FRAME.margin),
  );
  const [anchorX, anchorY] = pinAnchor(scale);
  return {
    box: [
      centre[0] - anchorX / perTwip,
      centre[1] - anchorY / perTwip,
      (width ?? 0) / perTwip,
      (height ?? 0) / perTwip,
    ],
    width: width ?? 0,
    height: height ?? 0,
    ratio,
  };
}

// Drawn from their own pixels these fall outside fidelity at ratios 2 or 3 (docs/data-sources.md, Art files).
export const SAMPLED_ONLY: ReadonlySet<UiSymbolName> = new Set<UiSymbolName>([
  "dialogHeader",
  "legendDisabled",
  "changeArrow",
]);

const sampledOnly = (stem: string): boolean =>
  UI_SYMBOL_NAMES.some((name) => name === stem && SAMPLED_ONLY.has(name));

/** Writes the art files of the extraction to `dataDir`; each file's path is relative to atlas.json. */
export class ArtWriter {
  readonly #dataDir: string;

  constructor(dataDir: string) {
    this.#dataDir = dataDir;
  }

  /** Writes `bytes` under `folder` as `<stem>.<hash>.<extension>` and returns its path. */
  write(folder: ArtFolder, stem: string, extension: string, bytes: Uint8Array): ArtFile {
    return `data/${folder}/${writeHashed(join(this.#dataDir, folder), stem, extension, bytes)}`;
  }

  /** `bitmap` as one lossless WebP or PNG. */
  async raster(folder: ArtFolder, stem: string, bitmap: SvgBitmap): Promise<ArtFile> {
    const { bytes, extension } = await smallestRaster(bitmap);
    return this.write(folder, stem, extension, bytes);
  }

  /**
   * `bitmap` as one lossy WebP at the map tiles' quality, for every ratio: a painting as large as
   * the world view's backdrop, which lossless would make five times larger.
   */
  async painting(folder: ArtFolder, stem: string, bitmap: SvgBitmap): Promise<ArtFiles> {
    const bytes = new Uint8Array(
      await sharp(bitmap.rgba, { raw: { width: bitmap.width, height: bitmap.height, channels: 4 } })
        .webp({ quality: TILE_QUALITY })
        .toBuffer(),
    );
    const file = this.write(folder, stem, "webp", bytes);
    return [file, file, file];
  }

  /**
   * `layers` in `view` at each ratio of `RATIOS`: an element that is one bitmap (`pureBitmap`) as
   * a raster, at its own pixels where the ratio enlarges it and it fills the view (`nativeBitmap`)
   * unless it is in `SAMPLED_ONLY`, otherwise sampled on the ratio's device pixels as Scaleform
   * samples it; any other as an SVG document.
   */
  async picture(
    folder: ArtFolder,
    stem: string,
    layers: ReadonlyArray<PinLayer>,
    view: (ratio: number) => SvgView,
    bitmaps: ReadonlyMap<string, SvgBitmap>,
  ): Promise<ArtFiles> {
    const bitmap = pureBitmap(layers);
    const [one, two, three] = await Promise.all(
      RATIOS.map((ratio) =>
        bitmap === undefined
          ? this.#svg(folder, stem, (href) => svgDocument(layers, view(ratio), bitmaps, href))
          : this.raster(
              folder,
              stem,
              (sampledOnly(stem) ? undefined : nativeBitmap(bitmap, view(ratio), bitmaps)) ??
                rasterPicture(bitmap, view(ratio), bitmaps),
            ),
      ),
    );
    if (one === undefined || two === undefined || three === undefined) {
      throw new Error(`${stem} without its three ratios`);
    }
    return [one, two, three];
  }

  /** A frame's nine-sliced document at each ratio of `RATIOS`, and its size in CSS px. */
  async frame(
    stem: string,
    frame: Parameters<typeof frameDocument>[0],
    bitmaps: ReadonlyMap<string, SvgBitmap>,
  ): Promise<{ readonly files: ArtFiles; readonly width: number; readonly height: number }> {
    const { width, height } = frameSize(frame.viewBox);
    const [one, two, three] = await Promise.all(
      RATIOS.map((ratio) =>
        this.#svg("ui", stem, (href) => frameDocument(frame, ratio, bitmaps, href).svg),
      ),
    );
    if (one === undefined || two === undefined || three === undefined) {
      throw new Error(`${stem} without its three ratios`);
    }
    return { files: [one, two, three], width, height };
  }

  /** A pin symbol's picture at `scale`, in JPEXS's box, the point `centre` at the anchor. */
  async pin(
    folder: ArtFolder,
    stem: string,
    layers: ReadonlyArray<PinLayer>,
    scale: number,
    bitmaps: ReadonlyMap<string, SvgBitmap>,
    centre: readonly [number, number] = [0, 0],
  ): Promise<PinPicture> {
    const { width, height } = pinView(scale, 1);
    return {
      files: await this.picture(
        folder,
        stem,
        layers,
        (ratio) => pinView(scale, ratio, centre),
        bitmaps,
      ),
      width,
      height,
      anchor: pinAnchor(scale),
    };
  }

  /**
   * The document `write` makes, written as SVG, each bitmap it embeds as a lossless WebP or PNG data
   * URL, whichever is smaller (`smallestRaster`).
   */
  async #svg(
    folder: ArtFolder,
    stem: string,
    write: (href: ImageHref) => string,
  ): Promise<ArtFile> {
    const images: Array<SvgBitmap> = [];
    // A placeholder per bitmap: the documents the writer makes never hold an "@".
    const document = write((bitmap) => `@bitmap${images.push(bitmap) - 1}@`);
    const hrefs = await Promise.all(
      images.map(async (bitmap) => {
        const { bytes, extension } = await smallestRaster(bitmap);
        return `data:image/${extension};base64,${Buffer.from(bytes).toString("base64")}`;
      }),
    );
    const embedded = document.replaceAll(/@bitmap(\d+)@/g, (_, index: string) => {
      const href = hrefs[Number(index)];
      if (href === undefined) throw new Error(`no bitmap ${index} in ${stem}`);
      return href;
    });
    return this.write(folder, stem, "svg", new TextEncoder().encode(embedded));
  }
}
