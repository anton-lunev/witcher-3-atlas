import { expect, test } from "vitest";
import { assemble, isBlank, isTransparent, reduce } from "../../tools/tiles/downsample.ts";

const px = (...pixels: ReadonlyArray<readonly [number, number, number, number]>): Uint8Array =>
  Uint8Array.from(pixels.flat());
const RED = [255, 0, 0, 255] as const;
const CLEAR = [0, 0, 0, 0] as const;

test("reduce averages each 2 x 2 block, weighting colour by alpha", () => {
  // a 4 x 4 image, row by row; each output pixel comes from one 2 x 2 block
  // oxfmt-ignore
  const input = px(
    RED, RED, [10, 20, 30, 255], [20, 30, 40, 255],
    CLEAR, CLEAR, [30, 40, 50, 255], [41, 50, 60, 255],
    CLEAR, CLEAR, [100, 0, 0, 255], [200, 0, 0, 85],
    CLEAR, CLEAR, CLEAR, CLEAR,
  );
  expect([...reduce(input, 4)]).toEqual([
    255, 0, 0, 128, 25, 35, 45, 255, 0, 0, 0, 0, 125, 0, 0, 85,
  ]);
});

test("assemble places four quarters and leaves a missing one transparent", () => {
  const quarter = (value: number): Uint8Array => new Uint8Array(4).fill(value); // one pixel
  expect([...(assemble([quarter(1), undefined, quarter(3), quarter(4)], 2) ?? [])]).toEqual([
    1, 1, 1, 1, 0, 0, 0, 0, 3, 3, 3, 3, 4, 4, 4, 4,
  ]);
  expect(assemble([undefined, undefined, undefined, undefined], 2)).toBeUndefined();
});

test("only an image without any alpha is transparent", () => {
  expect(isTransparent(px(CLEAR, [9, 9, 9, 0]))).toBe(true);
  expect(isTransparent(px(CLEAR, [0, 0, 0, 1]))).toBe(false);
});

test("an image is blank when every pixel is black or transparent", () => {
  expect(isBlank(px([0, 0, 0, 255], CLEAR, [8, 8, 8, 255], [200, 0, 0, 0]))).toBe(true);
  expect(isBlank(px([0, 0, 0, 255], [0, 9, 0, 255]))).toBe(false);
});
