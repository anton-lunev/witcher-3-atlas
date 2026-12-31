import { mkdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { readAtlas3d } from "../scene/intermediate.ts";
import { packScene } from "../scene/pack.ts";
import { Schema } from "effect";
import { SceneManifest } from "../../src/data/scene-schema.ts";
import { openPack } from "../../src/scene/pack.ts";
import { runnerImport } from "vite";
import { Terrain } from "../../src/scene/terrain.ts";
import { readLibrary, readShape } from "../../src/scene/library.ts";

const {
  module: { readChunk },
} = await runnerImport(resolve("src/scene/load.ts"), { configFile: false });
const region = process.argv[2];
if (!region || !/^[-a-z0-9]+$/.test(region)) throw Error("Expected atlas region id");
const root = resolve(process.argv[3] ?? "reference/atlas3d");
const input = resolve(root, region),
  output = resolve(process.argv[4] ?? resolve(input, "scene"));

const source = readAtlas3d(root, region);
if (source.region !== region) throw Error("Region mismatch");
if (typeof source.water === "object" && source.water.length !== (source.heights.cells + 1) ** 2)
  throw Error("Incomplete water grid");
const packed = packScene(source, {
  chunkCells: source.world.size > 2200 ? 64 : undefined,
  gzip: (bytes) => gzipSync(bytes, { level: 9 }),
});
const manifest = Schema.decodeUnknownSync(Schema.fromJsonString(SceneManifest))(
  new TextDecoder().decode(packed.files.get(packed.manifest)),
);
const { overview, materials, trees, libraries, chunks } = manifest;
const transforms = source.models.reduce((n, m) => n + m.placements.length / 12, 0);
async function unpack(file) {
  const data = packed.files.get(file);
  if (!data) throw Error("Missing " + file);
  return openPack(data.slice().buffer);
}
const terrain = new Terrain(manifest, chunks, await unpack(overview.file));
for (const sheet of [materials.roof, materials.facade, materials.prop]) {
  const parts = await Promise.all(sheet.files.map(unpack));
  for (let i = 0; i < sheet.count; i++) {
    const key = String(i),
      part = parts.find((p) => p.has(key));
    if (!part?.read(key, "u8").length) throw Error("Missing texture " + key);
  }
}
const forest = await unpack(trees.file);
for (const [i] of trees.species.entries())
  for (const lod of ["near", "mid"]) readShape(forest, i + "." + lod);
const loaded = new Map();
for (const [i, lib] of libraries.entries())
  loaded.set(i, readLibrary(await unpack(lib.file), lib.count));
let placed = 0,
  standing = 0;
for (const chunk of chunks) {
  const refs = new Map(chunk.libraries.map((i) => [i, loaded.get(i)]));
  const scene = readChunk({ manifest, terrain }, chunk, await unpack(chunk.file), refs);
  for (const group of scene.placed) placed += group.matrices.length / 12;
  for (const trees of scene.trees) standing += trees.length / 5;
}
if (placed !== transforms) throw Error("Incomplete placement round trip");
mkdirSync(output, { recursive: true });
let total = 0;
for (const [file, bytes] of packed.files) {
  if (bytes.length > 25 * 1024 ** 2) throw Error("Oversize file " + file);
  total += bytes.length;
  writeFileSync(resolve(output, file), bytes);
}
writeFileSync(resolve(output, "manifest.json"), JSON.stringify(manifest));
console.log(region, {
  placed,
  standing,
  chunks: chunks.length,
  libraries: libraries.length,
  bytes: total,
});
