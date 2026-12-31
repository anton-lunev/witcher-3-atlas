import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
const folder = resolve(process.argv[3] ?? "reference/atlas3d", "shared");
mkdirSync(folder, { recursive: true });
import { decodeBC7 } from "./bc7.mjs";
import { openGame } from "../extract/game.ts";
import { openFile } from "../extract/files.ts";
import { openTextureCache } from "../extract/textures.ts";
import { chromium } from "playwright";
import { inflateSync, gzipSync } from "node:zlib";
import { writeFileSync } from "node:fs";
import sharp from "sharp";
import { decodeDxt1, decodeDxt5 } from "../extract/dxt.ts";
const g = openGame(process.argv[2]),
  tc = openTextureCache(g.textureCache),
  f = openFile(g.textureCache);
const browser = await chromium.launch({
  channel: "chromium",
  args: ["--enable-gpu", "--use-angle=d3d11"],
});
const page = await browser.newPage();
function parse(b) {
  let addr;
  for (let i = 1800; i < 4200; i += 4)
    if (b.readInt32LE(i - 8) < 0 && b.readInt32LE(i) === 48) {
      addr = i;
      break;
    }
  if (!addr) throw Error("no mesh");
  const strides = [];
  while ([40, 44, 48].includes(b.readInt32LE(addr + 720 * strides.length)))
    strides.push(b.readInt32LE(addr + 720 * strides.length));
  const base = addr + 720 * (strides.length + 1) + 20,
    levels = b.readInt32LE(base),
    start = base + 4 + levels * 24;
  let p = start + strides.length * 20;
  const out = [];
  let k = 0;
  for (let l = 0; l < levels; l++) {
    const chunks = [];
    for (let j = 0; j < b.readInt32LE(base + 4 + l * 24); j++, k++) {
      const a = start + k * 40,
        verts = b.readInt32LE(a + 12),
        indices = b.readInt32LE(a + 24),
        step = strides[k];
      const data = b.subarray(p, p + verts * step);
      p += verts * step;
      const ix = b.subarray(p, p + indices * 2);
      p += indices * 2 + (indices % 2) * 2;
      if (
        indices % 3 ||
        !verts ||
        Array.from({ length: indices }, (_, i) => ix.readUInt16LE(i * 2)).some((i) => i >= verts)
      )
        throw Error("bad indices " + [k, p, verts, indices, step]);
      chunks.push({ verts, indices, step, data, ix });
    }
    out.push(chunks);
  }
  if (p !== b.length) throw Error("bad length " + [p, b.length]);
  return out;
}
async function texture(name) {
  const e = tc.entries.find(
    (e) =>
      (name !== "grass_common" || e.path.startsWith("environment/")) &&
      e.path.endsWith("/" + name + ".dds"),
  );

  let offset = e.page * 4096,
    w = e.width,
    h = e.height;
  while (Math.max(w, h) > 1024) {
    offset += 9 + Buffer.from(f.read(offset, 4)).readUInt32LE(0);
    w /= 2;
    h /= 2;
  }
  const size = Buffer.from(f.read(offset, 4)).readUInt32LE(0);
  const data = inflateSync(f.read(offset + 9, size));
  if (e.format === 8) {
    return sharp(decodeDxt5(data, w, h), { raw: { width: w, height: h, channels: 4 } });
  }
  const image = await decodeBC7(page, data, w, h);
  return sharp(image, { raw: { width: w, height: h, channels: 4 } });
}
try {
  const models = [];
  for (const [name, kind] of [
    ["betula_dwarf_low", "betula"],
    ["pinus_dead_med", "pinus"],
    ["pinus_slim_big", "pinus"],
    ["alnus_common_medium", "alnus"],
  ]) {
    const p = g.list(".srt").find((o) => o.entry.path.endsWith("/" + name + ".srt")).entry.path;
    const raw = Buffer.from(g.read(p)),
      b = raw.subarray(raw.indexOf("SRT 07"));
    const levels = parse(b);
    const geometry = [levels[0], name === "pinus_dead_med" ? levels[1] : levels.at(-1)].map(
      (chunks) => {
        const v = [],
          ix = [];
        for (const { step, verts, indices, data, ix: ids } of chunks) {
          const d = new DataView(data.buffer, data.byteOffset, data.length),
            base = v.length / 9;
          for (let i = 0; i < verts; i++) {
            const val = (k) => d.getFloat16(i * step + k * 2, true);
            v.push(
              val(0),
              val(1),
              val(2),
              val(4),
              val(5),
              step === 48 ? 0 : 1,
              ...(step === 44 ? [val(3), val(6), val(7)] : [0, 0, 0]),
            );
          }
          for (let i = 0; i < indices; i++) ix.push(ids.readUInt16LE(i * 2) + base);
        }
        const pack = (a) => gzipSync(Buffer.from(a.buffer)).toString("base64");
        return [pack(new Float16Array(v)), pack(new Uint16Array(ix))];
      },
    );
    const leaf = await texture(kind);
    const img = await leaf
      .resize(512, 512, { fit: "fill" })
      .webp({ quality: 76, alphaQuality: 65 })
      .toBuffer();
    models.push({
      name,
      geometry,
      img: name === "pinus_dead_med" ? null : img.toString("base64"),
      height: b.readFloatLE(40),
    });
  }
  writeFileSync(resolve(folder, "trees.json"), JSON.stringify(models));

  const tex = rawTex(tc.find("levels/prolog_village/prolog_village.texarray"));
  const textures = [9, 10, 1, 4, 23].map((i) => tex.subarray(2097152 * i, 2097152 * (i + 1)));
  for (const name of [
    "village_thatched_roof_old_alpha.xbm",
    "old_village_bridge_stone.xbm",
    "poor_wood_outdoor_planks.xbm",
  ])
    textures.push(rawTex(tc.entries.find((e) => e.path.endsWith("/" + name))));
  textures.push(tex.subarray(24 * 2097152, 25 * 2097152));
  const pieces = [];
  for (const [i, raw] of textures.entries()) {
    const size = i < 5 || i === 8 ? 2048 : 4096;
    const buf = (i === 5 ? decodeDxt5 : decodeDxt1)(raw, size, size);
    pieces.push({
      input: await sharp(buf, { raw: { width: size, height: size, channels: 4 } })
        .removeAlpha()
        .resize(512)
        .png()
        .toBuffer(),
      left: 0,
      top: i * 512,
    });
  }
  // One slice for every meadow. Composite the blades in overlapping groups before mipmapping.
  const sources = await Promise.all(
    ["grass_common_bob", "flowers_new", "grass_common"].map(async (name) =>
      (await texture(name)).resize(512).png().toBuffer(),
    ),
  );
  const crops = [
    [0, 256, 0, 256, 150],
    [0, 256, 154, 256, 171],
    [0, 256, 326, 256, 184],
    [0, 143, 767, 369, 257],
    [0, 144, 513, 366, 248],
    [2, 335, 257, 66, 63],
    [2, 207, 257, 63, 63],
    [2, 128, 30, 64, 126],
    [2, 0, 128, 64, 128],
    [2, 65, 155, 63, 101],
    [2, 127, 153, 81, 112],
    [0, 0, 258, 255, 253],
    [0, 0, 0, 255, 255],
    [1, 256, 144, 160, 136],
    [1, 17, 263, 216, 241],
    [2, 126, 265, 81, 120],
  ];
  for (const [i, [src, left, top, width, height]] of crops.entries()) {
    const plant = sharp(sources[src]).extract({ left, top, width, height });
    const layers = [];
    for (const [x, w, h] of i < 10
      ? [
          [19, 86, 122],
          [2, 70, 98],
          [53, 73, 109],
        ]
      : [[3, 122, 122]]) {
      const patch = plant.clone().resize(w, h, { fit: "fill" });
      if (x === 2) patch.flop();
      layers.push({ input: await patch.png().toBuffer(), left: x, top: 125 - h });
    }
    pieces.push({
      input: await sharp({ create: { width: 128, height: 128, channels: 4, background: "#0000" } })
        .composite(layers)
        .png()
        .toBuffer(),
      left: (i % 4) * 128,
      top: textures.length * 512 + (i >> 2) * 128,
    });
  }
  const mats = await sharp({
    create: { width: 512, height: 512 * (textures.length + 1), channels: 4, background: "#0000" },
  })
    .composite(pieces)
    .webp({ quality: 77, alphaQuality: 62 })
    .toBuffer();

  writeFileSync(resolve(folder, "surfaces.webp"), mats);
} finally {
  await browser.close();
  tc.close();
  f.close();
  g.close();
}
function rawTex(e) {
  const b = Buffer.from(f.read(e.page * 4096, e.compressedSize));
  return inflateSync(b.subarray(9));
}
