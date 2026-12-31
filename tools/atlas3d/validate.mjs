import { resolve } from "node:path";
import { existsSync } from "node:fs";
import sharp from "sharp";
import { settings } from "./world.mjs";
const id = process.argv[2];
if (!id || !/^[-a-z0-9]+$/.test(id)) throw Error("Expected an atlas region ID");
const root = resolve(process.argv[3] ?? "reference/atlas3d");
const folder = resolve(root, id);
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
const json = (name) => JSON.parse(readFileSync(resolve(folder, name + ".json")));
const textures = json("texture-index");
const inventory = json("inventory");
const { headers, packed, images, extras } = json("buildings");
const cutout =
  /(?:grass_common|dry_branches|grass_marsh|quercus_deform)\.dds(?:~stalks)?$|(?:haystack_(?:branch|alpha)|prp_poor_trader_tarp_d)\.xbm$/;
if (id === "velen-novigrad") {
  const oak = inventory.find((model) => model.name === "querqus_deform_bald");
  assert(oak, "Missing Bald Mountain oak");
  assert.equal(oak.detail, 0, "Missing full oak geometry");
  assert.equal(oak.tier, 0, "The oak must be in the overview");
  assert.deepEqual(
    oak.instances.map(([file]) => file),
    ["nml_surface/q111_imlerith/tree/tree.w2l"],
  );
  assert(
    oak.masked.some((path) => path.endsWith("/quercus_deform.dds")),
    "Missing oak crown",
  );
  assert(
    oak.materials.some(
      (path) => path.endsWith("/querqus_bark_deform.dds") && !oak.masked.includes(path),
    ),
    "Missing oak trunk",
  );
  const mountain = "nml_surface/q111_imlerith/";
  const arena = mountain + "corrupted_tree_arena/arena_deco.w2l";
  const count = (pattern, layer) =>
    inventory
      .filter(({ name }) => pattern.test(name))
      .reduce((n, model) => n + model.instances.filter(([file]) => file === layer).length, 0);
  assert.equal(count(/^cave_roots_/, arena), 24, "Missing hanging roots");
  assert.equal(count(/^lessun_root_/, arena), 72, "Missing arena roots");
  assert.equal(count(/^witches_ear_string_/, mountain + "physics.w2l"), 15, "Missing votives");
  assert.equal(
    count(/^candle_/, mountain + "pagan_shrine/blockout.w2l"),
    7,
    "Missing shrine candles",
  );
  assert.equal(count(/^old_chest$/, "gameplay/loot/unique/q111.w2l"), 1, "Missing summit chest");
  assert.equal(count(/^old_chest_lid$/, "gameplay/loot/unique/q111.w2l"), 1, "Missing chest lid");
  assert.equal(count(/^drakkar_chest$/, mountain + "loot.w2l"), 1, "Missing approach chest");
}
for (const [slot, path] of Object.entries(textures)) {
  if (!cutout.test(path)) continue;
  const id = Number(slot);
  const data = Buffer.from(id >= 8192 ? extras[id - 8192] : images[id - 4096], "base64");
  const alpha = await sharp(data).extractChannel(3).raw().toBuffer();
  assert(alpha.some((n) => n < 110) && alpha.some((n) => n >= 110), path + " lost its cutout");
}
const binary = gunzipSync(Buffer.from(packed, "base64"));
assert.equal(headers.length, inventory.length);
assert(
  images.length <= 256 && extras.length <= 256,
  "A texture sheet exceeds the WebGL 2 minimum layer limit",
);
let offset = 0,
  instances = 0;
for (const [index, [tier, n, vertices, indices]] of headers.entries()) {
  const model = inventory[index];
  assert.equal(n, model.instances.length, model.name);
  assert.equal(indices, model.tri * 3, model.name);
  assert.equal(tier, model.tier);
  if (model.levels) assert(model.detail >= 0 && model.detail < model.levels);
  if (/roof|road_sign|windmill|^board_/.test(model.name) && model.levels)
    assert.equal(model.detail, 0, model.name);
  for (const [, x, y, z] of model.instances) {
    assert.deepEqual(
      [9, 10, 11].map((k) => binary.readInt32LE(offset + 4 * k) / 100),
      [x, y, z],
      model.name,
    );
    const b = Array.from({ length: 9 }, (_, k) => binary.readInt32LE(offset + 4 * k) / 10000);
    const det =
      b[0] * (b[4] * b[8] - b[5] * b[7]) -
      b[1] * (b[3] * b[8] - b[5] * b[6]) +
      b[2] * (b[3] * b[7] - b[4] * b[6]);
    assert(Math.abs(det) > 1e-10, model.name + " singular transform");
    offset += 48;
    instances++;
  }
  assert(!/^(blockout_box|interior_window_distance_block)$/.test(model.name));
  const slots = new Set();
  offset += vertices * 10;
  const firstMaterial = offset;
  for (let i = 0; i < vertices; i++, offset += 2) {
    const slot = binary.readUInt16LE(offset);
    slots.add(slot);
    const id = slot & 16383;
    assert(slot < 32768 && textures[id], model.name);
    assert(
      id === 0 ||
        (id >= 4096 && id < 4096 + images.length) ||
        (id >= 8192 && id < 8192 + extras.length),
      model.name,
    );
  }
  assert.deepEqual(slots, new Set(model.slots), model.name);
  const materials = [...slots].map((s) => textures[s & 16383]);
  const masked = [...slots].filter((s) => s >= 16384).map((s) => textures[s & 16383]);
  assert.deepEqual(new Set(materials), new Set(model.materials), model.name);
  assert.deepEqual(new Set(masked), new Set(model.masked), model.name);
  for (const path of materials) if (cutout.test(path)) assert(masked.includes(path), model.name);
  let vertex = 0,
    faceMaterial = 0;
  for (let i = 0; i < indices; i++, offset += 2) {
    vertex = (vertex + binary.readUInt16LE(offset)) & 65535;
    assert(vertex < vertices, model.name);
    const material = binary.readUInt16LE(firstMaterial + vertex * 2);
    if (i % 3 === 0) faceMaterial = material;
    else assert.equal(material, faceMaterial, model.name + " mixed material on one triangle");
  }
}
assert.equal(offset, binary.length);

const world = json("world");
assert.equal(world.id, id);
const sections = json("map").map((data) => gunzipSync(Buffer.from(data, "base64")));
const [elevations, roads, cover, vegetation, mask, details] = sections;
assert.equal(elevations.length, 513 * 513 * 2);
assert.equal(roads.length, 2048 ** 2);
assert(roads.every((value) => value <= 5));
if (world.water?.grid) {
  const grid = readFileSync(resolve(folder, "water.f32"));
  assert.equal(grid.length, 513 * 513 * 4);
  for (let at = 0; at < grid.length; at += 4)
    assert(Number.isFinite(grid.readFloatLE(at)), "Invalid water level");
}
assert.ok(cover.length === 512 ** 2 || cover.length === 1024 ** 2);
assert.ok(cover.every((v) => v >> 4 <= 8));
const config = await settings(id);
if (config.groundCover) {
  assert.equal(cover.length, 1024 ** 2);
  assert(
    cover.some((v) => v >= 16),
    "No ground cover",
  );
}
if (config.atmosphere) assert(sections[6], "Missing atmosphere");
if (sections[6]) {
  const area = sections[6];
  assert.equal(area.length, 256 * 256 * 4);
  assert(
    area.some((v) => v > 0),
    "Empty atmosphere",
  );
  if (id === "white-orchard")
    for (let i = 0; i < 4; i++)
      assert(
        area.some((v, j) => j % 4 === i && v > 128),
        "Empty atmospheric channel " + i,
      );
}
assert.equal(mask.length, 512 ** 2);
assert.equal(details.length, mask.reduce((a, b) => a + b, 0) * 50);
assert.equal(vegetation.length, world.trees * 5);
for (let i = 0; i < vegetation.length; i += 5) {
  const x = vegetation.readInt16LE(i) * world.treeUnit,
    y = vegetation.readInt16LE(i + 2) * world.treeUnit;
  assert(
    x >= world.x - 0.1 &&
      x <= world.x + world.size + 0.1 &&
      y >= world.y - 0.1 &&
      y <= world.y + world.size + 0.1,
  );
  assert(vegetation[i + 4] & 63);
}
for (let j = 0; j < 513; j++) {
  let z = 0;
  for (let i = 0; i < 513; i++) {
    z += elevations.readInt16LE((j * 513 + i) * 2);
    assert(z >= world.low * 10 - 1 && z <= world.high * 10 + 1);
  }
}
for (const name of ["ground.webp", "roof.webp"]) assert(existsSync(resolve(folder, name)));
for (const tree of JSON.parse(readFileSync(resolve(root, "shared", "trees.json"), "utf8"))) {
  assert(Number.isFinite(tree.height) && tree.height > 0, tree.name);
  assert.equal(tree.geometry.length, 2);
  for (const [v, i] of tree.geometry) {
    const count = gunzipSync(Buffer.from(v, "base64")).length / 18;
    assert(Number.isInteger(count) && count > 0, tree.name);
    const indices = gunzipSync(Buffer.from(i, "base64"));
    assert(indices.length > 0 && indices.length % 6 === 0, tree.name);
    for (let k = 0; k < indices.length; k += 2) assert(indices.readUInt16LE(k) < count, tree.name);
  }
}
console.log("Verified", headers.length, "shared meshes and", instances, "transforms");

const audit = json("audit");
console.log(id, {
  trees: world.trees,
  materials: Object.keys(textures).length,
  unresolved: audit.invalid.length,
  omitted: audit.excluded.length,
  unsupportedStreams: audit.unreadableStreams.length,
  unresolvedSectors: audit.unknownSectors,
});

assert.equal(audit.invalid.length, 0, "Unresolved models in audit.json");
assert.equal(audit.unreadableStreams.length, 0, "Unreadable placements");
assert.equal(audit.unknownSectors, 0, "Unknown sectors");
assert.equal(audit.roads.unsupported, 0, "Unsupported road data");

for (const [path, , reason] of audit.excluded)
  if (reason === "geometry budget")
    assert(
      !/bridge|road_sign|roof|signboard|windmill/.test(path.split("/").at(-1)),
      "Missing structure " + path,
    );
for (const [path, , missing, total] of audit.skippedChunks)
  assert(missing <= total * 0.05, "Missing more than 5% of the faces on " + path);
