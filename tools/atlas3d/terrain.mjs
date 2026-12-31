import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { gzipSync, inflateSync } from "node:zlib";
import sharp from "sharp";
import { openGame } from "../extract/game.ts";
import { readResource } from "../extract/cr2w.ts";
import { decodeDxt1 } from "../extract/dxt.ts";
import { openFile } from "../extract/files.ts";
import { openTextureCache } from "../extract/textures.ts";
import { options, settings } from "./world.mjs";
import { canopy } from "./canopy.mjs";
import { refineRelief } from "./ridges.ts";
import { writeOpenings } from "./openings.mjs";

// The terrain graph can reference another world's texture array.
function palette(game, w) {
  const cache = openTextureCache(game.textureCache),
    file = openFile(game.textureCache);
  try {
    const entry = readResource(game, w.material.import)
      .imports.map((i) => i.path)
      .filter((path) => path.endsWith(".texarray"))
      .map((p) => cache.find(p))
      .find((e) => e?.format === 7);
    if (!entry) throw Error("Missing terrain array " + w.material.import);
    let off = entry.page * 4096,
      side = entry.width;
    while (side > 64) {
      off += 9 + Buffer.from(file.read(off, 4)).readUInt32LE(0);
      side /= 2;
    }
    const bytes = inflateSync(file.read(off + 9, Buffer.from(file.read(off, 4)).readUInt32LE(0)));
    const length = (side * side) / 2;
    if (bytes.length < length * entry.slices) throw Error("Short terrain palette");
    return Array.from({ length: entry.slices }, (_, i) => {
      const data = decodeDxt1(bytes.subarray(i * length, (i + 1) * length), side, side);
      const rgb = [0, 0, 0];
      for (let j = 0; j < data.length; j += 4)
        for (let c = 0; c < 3; c++) rgb[c] += data[j + c] / (side * side);
      return rgb;
    });
  } finally {
    file.close();
    cache.close();
  }
}

function sampleTiles(game, world, collectCover) {
  const { w, res, count, dir, low, high } = world;
  const colours = palette(game, w);
  const rgb = Buffer.alloc(4096 * 4096 * 3);
  const materials = collectCover ? new Uint16Array(1024 ** 2) : undefined;
  const elevations = new Float32Array(2049 * 2049);
  const extent = count * res;
  const index = (n, dim) => Math.min(extent - 1, Math.floor((n * extent) / dim)) % res;
  for (let ty = 0; ty < count; ty++)
    for (let tx = 0; tx < count; tx++) {
      const base = dir + "terrain_tiles/tile_" + ty + "_x_" + tx + "_res" + res + ".w2ter.";
      const data = Buffer.from(game.read(base + "1.buffer"));
      const surface = Buffer.from(game.read(base + "2.buffer"));
      // Colour starts at a lower mip in larger worlds, after a height and control pair per mip.
      const mip = w.colormapStartingMip ?? 0;
      const lit = res >> mip;
      const light = decodeDxt1(game.read(base + (3 + 2 * mip) + ".buffer"), lit, lit);
      if (data.length !== res * res * 2 || surface.length !== res * res * 2)
        throw Error("Bad terrain data " + base);
      const end = (t) => (t === count - 1 ? 2049 : Math.ceil(((t + 1) * 2048) / count));
      for (let j = Math.ceil((ty * 2048) / count); j < end(ty); j++) {
        const v = index(j, 2048) * res;
        for (let i = Math.ceil((tx * 2048) / count); i < end(tx); i++) {
          elevations[j * 2049 + i] =
            low + ((high - low) * data.readUInt16LE((index(i, 2048) + v) * 2)) / 65535;
        }
      }
      for (let j = Math.ceil((ty * 4096) / count); j < Math.ceil(((ty + 1) * 4096) / count); j++) {
        const v = index(j, 4096) * res;
        for (
          let i = Math.ceil((tx * 4096) / count);
          i < Math.ceil(((tx + 1) * 4096) / count);
          i++
        ) {
          const p = v + index(i, 4096);
          const q = (index(j, 4096) >> mip) * lit + (index(i, 4096) >> mip);
          const word = surface.readUInt16LE(2 * p);
          const id = word & 31;
          if (materials && i % 4 === 2 && j % 4 === 2)
            materials[((4095 - j) >> 2) * 1024 + (i >> 2)] = word;
          const col = colours[Math.min(colours.length - 1, Math.max(id - 1, 0))];
          if (!col) throw Error("Invalid terrain material " + id + " in " + base);
          const brightness =
            1.31 * Math.max(0.67, Math.min(1.22, 1 + (light[q * 4 + 1] - 104) / 300));
          const start = 3 * ((4095 - j) * 4096 + i);
          for (let k = 0; k < 3; k++)
            rgb[start + k] = Math.min(255, Math.round(col[k] * brightness));
        }
      }
    }
  return { elevations, rgb, materials };
}
function detailMask(world, locations, detail = []) {
  const mask = new Uint8Array(512 * 512);
  for (const { name, instances, tier } of locations) {
    if (tier === 2 && instances[0]?.[0] !== "foliage") continue;
    const r = /castle|fortress|bridge|roof|windmill|tower|keep/.test(name) ? 2 : 1;
    for (const [, x, y] of instances) {
      const i = Math.floor(((x - world.x) * 512) / world.size),
        j = Math.floor(((y - world.y) * 512) / world.size);
      for (let v = Math.max(0, j - r); v <= Math.min(511, j + r); v++)
        for (let u = Math.max(0, i - r); u <= Math.min(511, i + r); u++) mask[v * 512 + u] = 1;
    }
  }
  for (const [x, y, r] of detail) {
    const units = world.size / 512;
    const i = Math.floor((x - world.x) / units),
      j = Math.floor((y - world.y) / units),
      n = Math.ceil(r / units);
    for (let v = Math.max(0, j - n); v <= Math.min(511, j + n); v++)
      for (let u = Math.max(0, i - n); u <= Math.min(511, i + n); u++) mask[v * 512 + u] = 1;
  }
  return mask;
}
export function packHeights(elevations, mask) {
  const delta = new Int16Array(513 * 513);
  const fine = new Int16Array(mask.reduce((a, b) => a + b, 0) * 25);
  let cursor = 0;
  for (let j = 0; j <= 512; j++) {
    let prev = 0;
    for (let i = 0; i <= 512; i++) {
      const p = j * 4 * 2049 + i * 4;
      const h = Math.round(elevations[p] * 10);
      delta[j * 513 + i] = h - prev;
      prev = h;
      if (i === 512 || j === 512 || !mask[j * 512 + i]) continue;
      for (let v = 0; v <= 4; v++)
        for (let u = 0; u <= 4; u++) {
          const d = Math.round(elevations[p + v * 2049 + u] * 100) - h * 10;
          if (Math.abs(d) > 32767) throw Error("Height delta overflow at " + [i, j]);
          fine[cursor++] = d;
        }
    }
  }
  return { delta, fine };
}

const game = openGame(process.argv[2]);
try {
  const region = options(game);
  const { id, folder, x, y, size, low, high } = region;
  const config = await settings(id);
  const { elevations, rgb, materials } = sampleTiles(game, region, config.groundCover);
  const roads = new Uint8Array(readFileSync(folder + "road-mask.bin"));
  if (roads.length !== 2048 ** 2) throw Error("Invalid road layer");
  const inventory = existsSync(folder + "inventory.json")
    ? JSON.parse(readFileSync(folder + "inventory.json", "utf8"))
    : [];
  await config.refine?.({ game, region, elevations, rgb, roads, inventory });
  const base = sharp(rgb, { raw: { width: 4096, height: 4096, channels: 3 } });
  const [blurred, cover] = await Promise.all([
    base.clone().blur(0.7).raw().toBuffer(),
    base.clone().resize(512).greyscale().raw().toBuffer(),
  ]);

  config.paint?.({ game, region, rgb: blurred, inventory });
  const light = Uint8Array.from(cover, (v) => Math.min(15, Math.max(0, Math.round((v - 45) / 8))));
  const land =
    config.groundCover?.({ game, region, materials, light, elevations, rgb: blurred, roads }) ??
    light;
  const surface = await sharp(blurred, { raw: { width: 4096, height: 4096, channels: 3 } })
    .webp({ quality: 68 })
    .toBuffer();
  const ground = (u, v) => elevations[Math.round(v * 2048) * 2049 + Math.round(u * 2048)];
  const { vegetation, treeUnit, records } = canopy(
    game,
    region,
    ground,
    roads,
    config.treeSpacing,
    config.canopyFilter?.(game, region) ?? config.grows,
  );
  const mask = detailMask(region, inventory, config.detail);
  config.markRivers?.(mask, region, elevations);
  refineRelief(mask, elevations, 4);
  writeOpenings(game, region, process.argv[4], mask);
  const { delta, fine } = packHeights(elevations, mask);
  const layers = [delta, roads, land, vegetation, mask, fine];
  if (config.atmosphere) layers.push(await config.atmosphere({ game, region, inventory }));
  const sections = layers.map((a) =>
    gzipSync(Buffer.from(a.buffer, a.byteOffset, a.byteLength)).toString("base64"),
  );
  const metadata = {
    id,
    x,
    y,
    size,
    low,
    high,
    treeUnit,
    water: config.water ?? { level: 0 },
    records,
    trees: vegetation.length / 5,
    patches: fine.length / 25,
  };
  writeFileSync(folder + "world.json", JSON.stringify(metadata));
  writeFileSync(folder + "map.json", JSON.stringify(sections));
  writeFileSync(folder + "ground.webp", surface);
  console.log(metadata);
} finally {
  game.close();
}
