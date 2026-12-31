import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync, inflateSync } from "node:zlib";
import { chromium } from "playwright";
import sharp from "sharp";
import { readResource } from "../extract/cr2w.ts";
import { decodeDxt1, decodeDxt5 } from "../extract/dxt.ts";
import { openFile } from "../extract/files.ts";
import { openGame } from "../extract/game.ts";
import { openTextureCache } from "../extract/textures.ts";
import { writeContainer } from "../scene/container.ts";
import { decodeBC7 } from "./bc7.mjs";
import { reader } from "./model.mjs";

// Bestiary icon stems identify the base appearance. Multipart bodies share bind-space coordinates.
const bodies = {
  drowner: "drowner",
  wolf: "wolf",
  bear: "bear_berserker_black",
  dog: "wild_dog",
  ghoul: "ghoul",
  alghoul: "alghoul",
  nekker: "nekker",
  zgnilec: "rotfiend",
  fogling: "fogling",
  harpy: "harpy",
  siren: "siren_morph2_monster",
  minionlvl1: "wildhunt_minion",
  gryphon: "gryphon",
  bazyliszek: "cockatrice",
  czart: "czart",
  fiend: "bies",
  wyvern: ["t_01__wyvern", "h_01__wyvern"],
  kuroliszek: "basilisk",
  panther: "panther",
  boar: ["t_01_wild_boar"],
  kikimore_worker: ["kikimore_01_small"],
  kikimore_warrior: ["kikimore_01"],
  troll: ["t_01__cave_troll", "h_01_tm__troll"],
  cyclop: "cyklop",
  golem: ["t_02__elemental"],
  earthelemental: "golem_lesser",
  gargoyle: ["t_01_gargoyle"],
  werewolf: ["t_01__werewolf", "h_01__werewolf"],
  waterhag: ["t_02__gravehag", "h_01__grave_hag"],
  gravehag: ["t_01__gravehag", "c_01__gravehag"],
  wraith: ["t_01__wraith", "d_01__wraith", "h_01__wraith"],
  noonwraith: ["t_01__noonwraith", "d_01__noonwraith", "c_01__noonwraith"],
  nightwraith: ["t_02__noonwraith", "d_02__noonwraith", "c_03__noonwraith"],
  katakan: "katakan",
  leshenlvl1: "lessun",
  garkain: "garkain",
  fleder: "fleder",
  graveir: "graveir",
  barghest: ["barghest_01"],
  sharley: "sharley",
  icegiant: ["t_01__ice_giant", "h_01__ice_giant", "l01__ice_giant"],
  endriagatailed: [
    "t_01__endriaga",
    "a_02__endriaga",
    "h_02__endriaga",
    "l_01__endriaga",
    "d_02__endriaga",
  ],
  endriagaspikey: [
    "t_01__endriaga",
    "a_03__endriaga",
    "h_03__endriaga",
    "l_01__endriaga",
    "d_03__endriaga",
  ],
  enddriagaworker: [
    "t_01__endriaga",
    "a_01__endriaga",
    "h_01__endriaga",
    "l_01__endriaga",
    "d_01__endriaga",
  ],
  arachas: ["t_01__arachas", "a_01__arachas", "h_01__arachas", "l_01__arachas"],
  blackspider: [
    "t_01__black_spider",
    "a_01__black_spider",
    "h_01__black_spider",
    "l_01__black_spider",
    "d_01__black_spider",
  ],
  toad: "toad",
  nightwraithmh103: ["t_01__nightwraith_mh", "d_01__nightwraith_mh", "c_03__noonwraith"],
  white_basilisk: "basilisk_white",
  icetroll: ["t_03__cave_troll", "h_03_tm__troll"],
  trollmh201: ["t_02__cave_troll", "h_02_tm__troll"],
  erynia: ["t_02__harpy"],
  licantropy: ["t_03__lycanthorpe"],
  lamiamh210: ["t_02__lamia_morph2_monster"],
  royalwyvern: ["t_04__wyvern", "h_05__wyvern"],
  kuroliszekmh101: ["t_02__basilisk"],
  gravehagmh106: ["t_05__gravehag", "h_02__grave_hag"],
  hagmh203: ["t_06__gravehag", "c_01__gravehag"],
  nekkermh202: ["t_05__nekker"],
  gryphonmh301: ["t_03__gryphon"],
  leshenmh302: ["t_02__lessun"],
  ancient: "ancient_lessun",
  wildhuntminion: ["t_03__wildhunt_minion"],
  katakanmh304: ["t_03__katakan"],
  noonwraithmh308: ["t_01__noonwraith_mh", "d_02__noonwraith_mh", "c_01__noonwraith"],
  arachasarmored: ["t_01__arachas", "a_02__arachas", "h_02__arachas", "l_01__arachas"],
  poisonarachas: ["t_01__arachas", "a_03__arachas", "h_03__arachas", "l_01__arachas"],
  arachasmh102: ["t_01__arachas", "a_01__arachas", "h_02__arachas", "l_01__arachas"],
  fortail: ["t_02__wyvern", "h_02__wyvern"],
  fortailmh08: ["t_05__wyvern", "h_06__wyvern"],
  ekkima: ["t_02__katakan"],
  ekimmamh104: ["t_04__katakan"],
  dracolizard: ["t_01__oszluzg", "h_01__oszluzg"],
  sharley_mh: ["t_02__sharley"],
  spriggan: "spriggan",
  dao: "golem",
  fireelemental: "elemental",
  iceelemental: ["t_02__golem_ice"],
  three_little_pigs: ["t_01_boar_fairytale", "c_01_boar_fairytale"],
  noonwraith0003: ["t_01__noonwraith", "d_01__noonwraith", "c_01__noonwraith"],
  foglingmh108: ["t_03__fogling"],
  wraithmh207: ["t_01__wraith", "d_01__wraith", "h_01__wraith"],
};
const [root, source = "reference/atlas3d/source", out = ".atlas-scenes/creatures"] =
  process.argv.slice(2);
const game = openGame(root);
const atlas = JSON.parse(readFileSync(join(source, "atlas.json"), "utf8"));
const bestiary = JSON.parse(readFileSync(join(source, atlas.bestiary), "utf8"));
const paths = game
  .list(".w2mesh")
  .map(({ entry }) => entry.path)
  .filter((p) => p.includes("characters/models/"));
const cache = openTextureCache(game.textureCache);
const file = openFile(game.textureCache);
const read = reader(game, null, [], () => 0, [], { keepSmallParts: true });
let browser, page;
async function texture(path, mask) {
  const e = cache.find(path);
  if (!e || ![7, 8, 10].includes(e.format)) throw Error("Unsupported creature material " + path);
  let offset = e.page * 4096,
    w = e.width,
    h = e.height;
  const length = () => Buffer.from(file.read(offset, 4)).readUInt32LE(0);
  while (Math.max(w, h) > 256 && Math.min(w, h) >= 8) {
    offset += 9 + length();
    w /= 2;
    h /= 2;
  }
  const bytes = inflateSync(file.read(offset + 9, length()));
  if (e.format === 10 && !page) {
    browser = await chromium.launch({
      channel: "chromium",
      args: ["--enable-gpu", "--use-angle=d3d11"],
    });
    page = await browser.newPage();
  }
  const pixels =
    e.format === 10
      ? await decodeBC7(page, bytes, w, h)
      : (e.format === 7 ? decodeDxt1 : decodeDxt5)(bytes, w, h);
  const image = sharp(pixels, { raw: { width: w, height: h, channels: 4 } });
  if (!mask) image.removeAlpha();
  return image.resize(128, 128, { fit: "fill" }).webp({ quality: 83 }).toBuffer();
}

// Area weighted normals cost three bytes per vertex and keep simplified surfaces smooth.
function directions(vertices, indices) {
  const normals = new Float32Array(vertices.length / 2);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * 6,
      b = indices[i + 1] * 6,
      c = indices[i + 2] * 6;
    const u = vertices[b] - vertices[a],
      v = vertices[b + 1] - vertices[a + 1],
      w = vertices[b + 2] - vertices[a + 2];
    const x = vertices[c] - vertices[a],
      y = vertices[c + 1] - vertices[a + 1],
      z = vertices[c + 2] - vertices[a + 2];
    for (const j of [a / 2, b / 2, c / 2]) {
      normals[j] += y * w - z * v;
      normals[j + 1] += z * u - x * w;
      normals[j + 2] += x * v - y * u;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const scale = 127 / (Math.hypot(normals[i], normals[i + 1], normals[i + 2]) || 1);
    for (let j = i; j < i + 3; j++) normals[j] = Math.round(normals[j] * scale);
  }
  return new Int8Array(normals);
}

function meshesOf(entry) {
  const journal = readResource(game, entry.source.depotPath);
  const template = journal.chunks.find((c) => c.properties.entityTemplate)?.properties
    .entityTemplate.import;
  if (!template) return;
  const meshes = new Set(),
    seen = new Set();
  function visit(path) {
    if (seen.has(path) || !game.find(path)) return;
    seen.add(path);
    for (const item of readResource(game, path).imports) {
      if (item.path.endsWith(".w2mesh")) meshes.add(item.path);
      else if (item.path.endsWith(".w2ent") && item.path.includes("characters/")) visit(item.path);
    }
  }
  visit(template);
  return meshes;
}

function partsOf(entry, key) {
  const meshes = meshesOf(entry);
  if (!meshes) console.warn("No journal entity template, using explicit depot parts for", entry.id);
  // Two journal entries use the same leshen icon but reference different bodies.
  if (
    key === "leshenmh302" &&
    [...(meshes ?? [])].some((p) => p.endsWith("/t_01__ancient_lessun.w2mesh"))
  )
    key = "ancient";
  const names = bodies[key];
  const choices = meshes ? [...meshes] : paths;
  return (typeof names === "string" ? ["t_01__" + names] : names).map((name) => {
    const options = choices.filter(
      (p) => p.endsWith("/" + name + ".w2mesh") && p.includes("characters/models/"),
    );
    const folder = entry.expansion === "hearts-of-stone" ? "dlc/ep1/" : "dlc/bob/";
    const path = options.find((p) => p.startsWith(folder)) ?? options[0];
    if (!path) throw Error("Missing mesh " + name + " for " + entry.id);
    return path;
  });
}

async function pack(parts) {
  const vertices = [],
    indices = [],
    layers = new Map(),
    sections = {};
  let min = Infinity;
  for (const path of parts) {
    const name = path.split("/").at(-1);
    const model = read(path, [{ name, m: [1, 0, 0, 0, 1, 0, 0, 0, 1] }]);
    if (!model) throw Error("Missing geometry " + name);
    const base = vertices.length / 6;
    for (const [x, y, z, u, v, surface, mask] of model.points) {
      const key = surface + "|" + mask;
      if (!layers.has(key)) {
        const layer = layers.size;
        layers.set(key, layer);
        sections[layer] = { type: "u8", data: await texture(surface, mask), gzip: false };
      }
      vertices.push(x, y, z, u, v, layers.get(key));
      min = Math.min(min, z);
    }
    for (const index of model.indices) indices.push(index + base);
  }
  for (let i = 2; i < vertices.length; i += 6) vertices[i] -= min;
  if (
    vertices.length / 6 > 65535 ||
    vertices.some((v) => !Number.isInteger(v) || Math.abs(v) > 32767)
  )
    throw Error("Creature exceeds packed bounds");
  return writeContainer(
    {
      ...sections,
      normals: { type: "i8", data: directions(vertices, indices) },
      vertices: { type: "i16", data: new Int16Array(vertices) },
      indices: { type: "u16", data: new Uint16Array(indices) },
    },
    gzipSync,
  );
}

try {
  mkdirSync(out, { recursive: true });
  const files = new Map(),
    index = {};
  const sizes = new Map();
  for (const entry of bestiary.entries) {
    const key = entry.icon?.match(/\/bestiary_(.+)_icon\.[\da-f]+\.webp$/)?.[1];
    if (!Object.hasOwn(bodies, key)) continue;
    const parts = partsOf(entry, key);
    const body = parts.join("|");
    if (!files.has(body)) {
      const bytes = await pack(parts);
      const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 16);
      const name = "creature." + hash + ".bin";
      if (!sizes.has(name)) writeFileSync(join(out, name), bytes);
      files.set(body, name);
      sizes.set(name, bytes.length);
    }
    index[entry.id] = files.get(body);
  }
  if (!files.size) throw Error("No matching bestiary entries");
  writeFileSync(join(out, "index.json"), JSON.stringify(index));
  const total = [...sizes.values()].reduce((sum, bytes) => sum + bytes, 0);
  console.log(sizes.size, "creature packs,", Object.keys(index).length, "entries,", total, "bytes");
} finally {
  await browser?.close();
  file.close();
  game.close();
}
