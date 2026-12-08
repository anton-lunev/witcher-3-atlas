import { expect, test } from "vitest";
import { fnv1a64, openTextureCache } from "../../tools/extract/textures.ts";
import {
  type TextureFixture,
  writeTextureCache,
} from "../../tools/fixtures/write-texture-cache.ts";
import { caught, save } from "./helpers.ts";

const fill = (
  width: number,
  height: number,
  colour: (x: number, y: number) => ReadonlyArray<number>,
): Uint8Array => {
  const rgba = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      rgba.set(colour(x, y), (y * width + x) * 4);
    }
  }
  return rgba;
};

// 8 × 4: the left block opaque red, the right block transparent blue.
const tile = fill(8, 4, (x) => (x < 4 ? [255, 0, 0, 255] : [0, 0, 255, 0]));
// 3 × 2, not a multiple of 4, so stored raw.
const floor = fill(3, 2, (x, y) => [x * 10, y * 20, 30, 40 + x]);
const textures: ReadonlyArray<TextureFixture> = [
  {
    path: "gameplay/gui_new/maps/fixture_land/level0/tile0x0.jpg",
    width: 8,
    height: 4,
    format: 8,
    rgba: tile,
  },
  { path: "gameplay/gui_new/interiors/hut.png", width: 3, height: 2, format: 253, rgba: floor },
  { path: "environment/cube.xbm", width: 4, height: 4, format: 7, rgba: new Uint8Array(8) },
];

test("FNV-1a 64 matches the published test value", () => {
  expect(fnv1a64(new TextEncoder().encode("a"))).toBe(0xaf63dc4c8601ec8cn);
  expect(fnv1a64(new Uint8Array(0))).toBe(0xcbf29ce484222325n);
});

test("the reader returns what the writer was given", () => {
  const cache = openTextureCache(save(writeTextureCache(textures)));
  expect(
    cache.entries.map((entry) => [
      entry.path,
      entry.width,
      entry.height,
      entry.format,
      entry.mips,
      entry.slices,
    ]),
  ).toEqual(
    textures.map((texture) => [texture.path, texture.width, texture.height, texture.format, 1, 1]),
  );
  const decodedTile = cache.decode(
    cache.find("gameplay/gui_new/maps/fixture_land/level0/tile0x0.jpg")!,
  );
  expect([decodedTile.width, decodedTile.height]).toEqual([8, 4]);
  expect(Buffer.compare(decodedTile.rgba, tile)).toBe(0);
  const decodedFloor = cache.decode(cache.find("gameplay/gui_new/interiors/hut.png")!);
  expect(Buffer.compare(decodedFloor.rgba, floor)).toBe(0);
  expect(cache.find("no/such.png")).toBeUndefined();
  cache.close();
});

test("the writer produces the documented layout", () => {
  const bytes = writeTextureCache(textures);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const footer = bytes.length - 32;
  expect(new TextDecoder().decode(bytes.subarray(footer + 24, footer + 28))).toBe("HCXT");
  expect(view.getUint32(footer + 28, true)).toBe(7);
  expect(view.getUint32(footer + 8, true)).toBe(3);
  expect(view.getUint32(footer + 12, true)).toBe(3);
  expect(view.getUint32(footer + 20, true)).toBe(0);
  const pathBytes = view.getUint32(footer + 16, true);
  expect(bytes.length).toBe(3 * 4096 + pathBytes + 3 * 52 + 32);
  expect(new TextDecoder().decode(bytes.subarray(3 * 4096, 3 * 4096 + 9))).toBe("gameplay\\");
  // The second texture starts on the second page: its chunk header says 24 bytes uncompressed and 0 chunks remaining.
  expect(view.getUint32(4096 + 4, true)).toBe(24);
  expect(bytes[4096 + 8]).toBe(0);
});

test("a short file, a wrong magic and a wrong checksum are corrupt input", () => {
  const good = writeTextureCache(textures);
  const short = save(good.subarray(0, 20));
  expect(caught(() => openTextureCache(short))).toMatchObject({
    _tag: "CorruptInput",
    file: short,
    offset: 0,
  });
  const magic = Uint8Array.from(good);
  magic[good.length - 8] = 0x58;
  expect(caught(() => openTextureCache(save(magic)))).toMatchObject({
    _tag: "CorruptInput",
    offset: good.length - 8,
  });
  const path = Uint8Array.from(good);
  path[3 * 4096] = 0x58;
  expect(caught(() => openTextureCache(save(path)))).toMatchObject({
    _tag: "CorruptInput",
    offset: good.length - 32,
    reason: expect.stringContaining("checksum"),
  });
  const cut = Uint8Array.from([...good.subarray(0, 100), ...good.subarray(200)]);
  expect(caught(() => openTextureCache(save(cut)))).toMatchObject({
    _tag: "CorruptInput",
    offset: cut.length - 32,
  });
});

test("a cache that does not exist is a missing resource naming its path", () => {
  // A name next to a fresh temporary file, in a folder nothing else writes to.
  const missing = `${save(new Uint8Array(0))}.missing`;
  expect(caught(() => openTextureCache(missing))).toMatchObject({
    _tag: "MissingResource",
    depotPath: missing,
  });
});

test("another cache version is refused by name", () => {
  const bytes = Uint8Array.from(writeTextureCache(textures));
  bytes[bytes.length - 4] = 6;
  expect(caught(() => openTextureCache(save(bytes)))).toMatchObject({
    _tag: "UnsupportedVersion",
    found: "6",
    supported: "7",
  });
});

test("an encoding the atlas does not use is refused on decode, not on open", () => {
  const cache = openTextureCache(save(writeTextureCache(textures)));
  expect(caught(() => cache.decode(cache.find("environment/cube.xbm")!))).toMatchObject({
    _tag: "UnsupportedVersion",
    found: "texture format 7, 1 mips, 1 slices",
  });
  cache.close();
});

test("damaged texture data is corrupt input at the texture's page", () => {
  const bytes = Uint8Array.from(writeTextureCache(textures));
  bytes[4096 + 9] = bytes[4096 + 9]! ^ 0xff;
  const cache = openTextureCache(save(bytes));
  expect(
    caught(() => cache.decode(cache.find("gameplay/gui_new/interiors/hut.png")!)),
  ).toMatchObject({ _tag: "CorruptInput", offset: 4096 });
  cache.close();
});

test("a path offset outside the path table is corrupt input at its entry", () => {
  const bytes = Uint8Array.from(writeTextureCache(textures));
  const view = new DataView(bytes.buffer);
  const footer = bytes.length - 32;
  const tablesAt = 3 * 4096;
  const firstEntry = tablesAt + view.getUint32(footer + 16, true);
  view.setInt32(firstEntry + 4, 100_000, true);
  view.setBigUint64(footer, fnv1a64(bytes.subarray(tablesAt, footer)), true);
  expect(caught(() => openTextureCache(save(bytes)))).toMatchObject({
    _tag: "CorruptInput",
    offset: firstEntry + 4,
  });
});

test("close can be called twice, and decode after close fails without reading", () => {
  const cache = openTextureCache(save(writeTextureCache(textures)));
  const entry = cache.find("gameplay/gui_new/interiors/hut.png")!;
  cache.close();
  cache.close();
  expect(() => cache.decode(entry)).toThrow("read after close");
});

test("the fixture writer rejects a block it cannot encode exactly", () => {
  const gradient = fill(4, 4, (x) => [x * 60, 0, 0, 255]);
  expect(() =>
    writeTextureCache([{ path: "a.jpg", width: 4, height: 4, format: 8, rgba: gradient }]),
  ).toThrow();
});
