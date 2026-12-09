// The pictures for the owner: one triptych per comparison (reference, app, difference) and one contact
// sheet per group and ratio.
import sharp, { type OverlayOptions } from "sharp";
import type { Rgba } from "./image.ts";
import type { Comparison } from "./metrics.ts";

const GAP = 8;
const LINE = 16;
const FONT_SIZE = 12;
/** A generous width of one character of the caption's monospace face, px. */
const CHARACTER = 7.5;
const SHEET_WIDTH = 1920;
const SHEET_BACKGROUND = { r: 32, g: 32, b: 32, alpha: 1 } as const;

const escapeXml = (text: string): string =>
  text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/** An opaque checkerboard of 8 px squares, so transparent pixels show as such. */
function checkerboard(width: number, height: number): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const shade = (Math.floor(x / 8) + Math.floor(y / 8)) % 2 === 0 ? 204 : 153;
      data.set([shade, shade, shade, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

/** The bytes as a Buffer over the same memory, which sharp's overlays take. */
const bufferOf = (bytes: Uint8Array): Buffer =>
  Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const rawInput = (image: Rgba, left: number, top: number): OverlayOptions => ({
  input: bufferOf(image.data),
  raw: { width: image.width, height: image.height, channels: 4 },
  left,
  top,
});

/**
 * The reference, the app's image and the heat map side by side at their pixel size on a
 * checkerboard, 8 px apart, with the caption's lines under them. Returns PNG bytes.
 */
export async function triptych(comparison: Comparison, caption: string): Promise<Uint8Array> {
  const images = [comparison.reference, comparison.app, comparison.heat];
  const lines = caption.split("\n");
  const imagesWidth = images.reduce((sum, image) => sum + image.width, 0) + GAP * 2;
  const imagesHeight = Math.max(...images.map((image) => image.height));
  const longest = Math.max(...lines.map((line) => line.length));
  const width = Math.max(imagesWidth, Math.ceil(longest * CHARACTER)) + GAP * 2;
  const height = GAP + imagesHeight + GAP + lines.length * LINE + GAP;
  const board = checkerboard(width, height);
  const layers: Array<OverlayOptions> = [];
  let left = GAP;
  for (const image of images) {
    layers.push(rawInput(image, left, GAP));
    left += image.width + GAP;
  }
  const textTop = GAP + imagesHeight + GAP;
  const text = lines
    .map(
      (line, index) =>
        `<text x="${GAP}" y="${textTop + (index + 1) * LINE - 4}">${escapeXml(line)}</text>`,
    )
    .join("");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect x="0" y="${textTop - GAP / 2}" width="${width}" height="${height - textTop + GAP / 2}" fill="#202020"/><g font-family="monospace" font-size="${FONT_SIZE}" fill="#f0f0f0">${text}</g></svg>`;
  layers.push({ input: Buffer.from(svg), left: 0, top: 0 });
  return sharp(board.data, { raw: { width, height, channels: 4 } })
    .composite(layers)
    .png()
    .toBuffer();
}

/**
 * The triptychs of one group and ratio, PNG bytes, laid out in rows at most 1920 px wide. A
 * triptych wider than a row is scaled down to fit it.
 */
export async function contactSheet(triptychs: ReadonlyArray<Uint8Array>): Promise<Uint8Array> {
  const room = SHEET_WIDTH - GAP * 2;
  const tiles = await Promise.all(
    triptychs.map(async (bytes) => {
      const { width, height } = await sharp(bytes).metadata();
      if (width <= room) return { input: bufferOf(bytes), width, height };
      const scaled = Math.max(1, Math.round((height * room) / width));
      const input = await sharp(bytes).resize(room, scaled).png().toBuffer();
      return { input, width: room, height: scaled };
    }),
  );
  const layers: Array<OverlayOptions> = [];
  let left = GAP;
  let top = GAP;
  let rowHeight = 0;
  let widest = 0;
  for (const tile of tiles) {
    if (left > GAP && left + tile.width > SHEET_WIDTH - GAP) {
      top += rowHeight + GAP;
      left = GAP;
      rowHeight = 0;
    }
    layers.push({ input: tile.input, left, top });
    left += tile.width + GAP;
    rowHeight = Math.max(rowHeight, tile.height);
    widest = Math.max(widest, left);
  }
  return sharp({
    create: {
      width: Math.max(widest, GAP * 2),
      height: top + rowHeight + GAP,
      channels: 4,
      background: SHEET_BACKGROUND,
    },
  })
    .composite(layers)
    .png()
    .toBuffer();
}
