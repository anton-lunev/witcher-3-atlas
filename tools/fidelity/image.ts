// RGBA images in memory (straight alpha, 8 bits per channel) and their PNG files, through sharp.
import sharp from "sharp";

export interface Rgba {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface Box {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** An image of one colour, transparent black by default. */
export function blank(
  width: number,
  height: number,
  fill: readonly [number, number, number, number] = [0, 0, 0, 0],
): Rgba {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < data.length; i += 4) data.set(fill, i);
  return { width, height, data };
}

async function decode(input: string | Uint8Array): Promise<Rgba> {
  const { data, info } = await sharp(input)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) throw new Error(`expected 4 channels, got ${info.channels}`);
  return {
    width: info.width,
    height: info.height,
    data: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
  };
}

/** The PNG file's pixels, with an alpha channel added when it has none. */
export const readPng = (file: string): Promise<Rgba> => decode(file);

/** The pixels of PNG bytes, such as a Playwright screenshot. */
export const decodePng = (bytes: Uint8Array): Promise<Rgba> => decode(bytes);

export async function writePng(file: string, image: Rgba): Promise<void> {
  await sharp(image.data, { raw: { width: image.width, height: image.height, channels: 4 } })
    .png()
    .toFile(file);
}

/** A window of an image; pixels outside the source are transparent. */
export function crop(image: Rgba, box: Box): Rgba {
  const out = blank(box.width, box.height);
  for (let y = 0; y < box.height; y++) {
    const sy = box.y + y;
    if (sy < 0 || sy >= image.height) continue;
    for (let x = 0; x < box.width; x++) {
      const sx = box.x + x;
      if (sx < 0 || sx >= image.width) continue;
      const source = (sy * image.width + sx) * 4;
      out.data.set(image.data.subarray(source, source + 4), (y * box.width + x) * 4);
    }
  }
  return out;
}

/** The image at the top left of a transparent canvas of this size. */
export function padTo(image: Rgba, width: number, height: number): Rgba {
  return image.width === width && image.height === height
    ? image
    : crop(image, { x: 0, y: 0, width, height });
}

/** The image over an opaque colour. */
export function over(image: Rgba, background: readonly [number, number, number]): Rgba {
  const data = new Uint8Array(image.data.length);
  for (let i = 0; i < data.length; i += 4) {
    const alpha = (image.data[i + 3] ?? 0) / 255;
    for (let c = 0; c < 3; c++) {
      data[i + c] = Math.round(
        (image.data[i + c] ?? 0) * alpha + (background[c] ?? 0) * (1 - alpha),
      );
    }
    data[i + 3] = 255;
  }
  return { width: image.width, height: image.height, data };
}

/** The median colour of the image's outer 2 px ring: the background round an element in a screenshot. */
export function borderMedian(image: Rgba): readonly [number, number, number] {
  const channels: [Array<number>, Array<number>, Array<number>] = [[], [], []];
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      if (x > 1 && y > 1 && x < image.width - 2 && y < image.height - 2) continue;
      const i = (y * image.width + x) * 4;
      for (let c = 0; c < 3; c++) channels[c]!.push(image.data[i + c] ?? 0);
    }
  }
  const median = (values: Array<number>): number =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  return [median(channels[0]), median(channels[1]), median(channels[2])];
}
