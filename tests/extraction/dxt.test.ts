import { expect, test } from "vitest";
import { decodeDxt1, decodeDxt3, decodeDxt5 } from "../../tools/extract/dxt.ts";

const pixels = (rgba: Uint8Array): Array<Array<number>> =>
  Array.from({ length: rgba.length / 4 }, (_, index) => [
    ...rgba.subarray(index * 4, index * 4 + 4),
  ]);

// Alpha indices 0..7 twice (bytes 88 c6 fa, twice). Colour indices 0, 1, 2, 3 in every row (byte e4).
const INDICES_ALPHA = [0x88, 0xc6, 0xfa, 0x88, 0xc6, 0xfa];
const INDICES_COLOUR = [0xe4, 0xe4, 0xe4, 0xe4];
const RED = [0x00, 0xf8];
const BLUE = [0x1f, 0x00];

test("eight-step alpha and four colours, red to blue", () => {
  const block = Uint8Array.from([0xfc, 0x00, ...INDICES_ALPHA, ...RED, ...BLUE, ...INDICES_COLOUR]);
  const row0 = [
    [255, 0, 0, 252],
    [0, 0, 255, 0],
    [170, 0, 85, 216],
    [85, 0, 170, 180],
  ];
  const row1 = [
    [255, 0, 0, 144],
    [0, 0, 255, 108],
    [170, 0, 85, 72],
    [85, 0, 170, 36],
  ];
  expect(pixels(decodeDxt5(block, 4, 4))).toEqual([...row0, ...row1, ...row0, ...row1]);
});

test("six-step alpha with 0 and 255, and four colours when c0 is below c1", () => {
  const block = Uint8Array.from([0x00, 0xfa, ...INDICES_ALPHA, ...BLUE, ...RED, ...INDICES_COLOUR]);
  const row0 = [
    [0, 0, 255, 0],
    [255, 0, 0, 250],
    [85, 0, 170, 50],
    [170, 0, 85, 100],
  ];
  const row1 = [
    [0, 0, 255, 150],
    [255, 0, 0, 200],
    [85, 0, 170, 0],
    [170, 0, 85, 255],
  ];
  expect(pixels(decodeDxt5(block, 4, 4))).toEqual([...row0, ...row1, ...row0, ...row1]);
});

test("channel expansion and interpolation round as documented", () => {
  // c0 = 0x1963: red 3, green 11, blue 3. c1 = black. Alpha 255 to 0.
  const block = Uint8Array.from([
    0xff,
    0x00,
    ...INDICES_ALPHA,
    0x63,
    0x19,
    0x00,
    0x00,
    ...INDICES_COLOUR,
  ]);
  const row0 = [
    [25, 45, 25, 255],
    [0, 0, 0, 0],
    [17, 30, 17, 219],
    [8, 15, 8, 182],
  ];
  const row1 = [
    [25, 45, 25, 146],
    [0, 0, 0, 109],
    [17, 30, 17, 73],
    [8, 15, 8, 36],
  ];
  expect(pixels(decodeDxt5(block, 4, 4))).toEqual([...row0, ...row1, ...row0, ...row1]);
});

test("a mid grey expands to 123, 125, 123", () => {
  const block = Uint8Array.from([0xff, 0xff, 0, 0, 0, 0, 0, 0, 0xef, 0x7b, 0xef, 0x7b, 0, 0, 0, 0]);
  expect(pixels(decodeDxt5(block, 4, 4))).toEqual(
    Array.from({ length: 16 }, () => [123, 125, 123, 255]),
  );
});

test("blocks are laid out left to right and cropped to the image", () => {
  const solid = (alpha: number, colour: ReadonlyArray<number>): Array<number> => [
    alpha,
    alpha,
    0,
    0,
    0,
    0,
    0,
    0,
    ...colour,
    ...colour,
    0,
    0,
    0,
    0,
  ];
  const data = Uint8Array.from([...solid(255, RED), ...solid(0, BLUE)]);
  const row = [
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [255, 0, 0, 255],
    [0, 0, 255, 0],
    [0, 0, 255, 0],
  ];
  expect(pixels(decodeDxt5(data, 6, 2))).toEqual([...row, ...row]);
});

test("BC1 with c0 above c1 has four opaque colours", () => {
  const block = Uint8Array.from([...RED, ...BLUE, ...INDICES_COLOUR]);
  const row = [
    [255, 0, 0, 255],
    [0, 0, 255, 255],
    [170, 0, 85, 255],
    [85, 0, 170, 255],
  ];
  expect(pixels(decodeDxt1(block, 4, 4))).toEqual([...row, ...row, ...row, ...row]);
});

test("BC1 with c0 not above c1 has three colours and a transparent index 3", () => {
  const block = Uint8Array.from([...BLUE, ...RED, ...INDICES_COLOUR]);
  const row = [
    [0, 0, 255, 255],
    [255, 0, 0, 255],
    [128, 0, 128, 255],
    [0, 0, 0, 0],
  ];
  expect(pixels(decodeDxt1(block, 4, 4))).toEqual([...row, ...row, ...row, ...row]);
});

test("BC1 crops the edge blocks to the image", () => {
  const block = Uint8Array.from([...RED, ...BLUE, 0, 0, 0, 0]);
  expect(pixels(decodeDxt1(block, 2, 3))).toEqual(
    Array.from({ length: 6 }, () => [255, 0, 0, 255]),
  );
});

test("BC2 reads four bits of alpha per pixel, low nibble first, and the colours as BC3 does", () => {
  // Alpha nibbles 0, 1, …, 15 in row order; colour indices 0, 1, 2, 3 in every row.
  const alpha = [0x10, 0x32, 0x54, 0x76, 0x98, 0xba, 0xdc, 0xfe];
  const block = Uint8Array.from([...alpha, ...RED, ...BLUE, ...INDICES_COLOUR]);
  const colours = [
    [255, 0, 0],
    [0, 0, 255],
    [170, 0, 85],
    [85, 0, 170],
  ];
  expect(pixels(decodeDxt3(block, 4, 4))).toEqual(
    Array.from({ length: 16 }, (_, index) => [...colours[index % 4]!, index * 17]),
  );
});

test("BC2 crops the edge blocks to the image", () => {
  const block = Uint8Array.from([...Array<number>(8).fill(0xff), ...RED, ...RED, 0, 0, 0, 0]);
  expect(pixels(decodeDxt3(block, 3, 2))).toEqual(
    Array.from({ length: 6 }, () => [255, 0, 0, 255]),
  );
});
