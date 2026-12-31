import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { format } from "oxfmt";
import { readResource } from "../extract/cr2w.ts";
import { openGame } from "../extract/game.ts";
import { world } from "./world.mjs";

const [, , installation, root = "reference/atlas3d", output = "src/scene/fire-lights.json"] =
  process.argv;
if (!installation)
  throw Error(
    "Usage: node tools/atlas3d/fire-lights.mjs GAME_DIRECTORY [ATLAS3D_DIRECTORY] [OUTPUT]",
  );

const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const source = join(root, "source");
const regions = read(join(source, "atlas.json")).regions;
const game = openGame(installation);
const templates = new Map();

// Only these templates have verified local mesh transforms. Medium pyres scale the mesh alone.
const fixturesByTemplate = new Map([
  ["torch_wall_metal", ["torch_wall_metal", 0]],
  ["torch_wall_metal_bounce", ["torch_wall_metal", 0]],
  ["torch_wall_metal_noshadow", ["torch_wall_metal", 0]],
  ["torch_wall_metal_staticshadow", ["torch_wall_metal", 0]],
  ["braziers_wall_round_bounce", ["braziers_wall_round", 1]],
  ["bonfire_medium", ["bonfire_large", 2, 0.3]],
  ["bonfire_large", ["bonfire_large", 3]],
]);
const meshes = new Set([...fixturesByTemplate.values()].map(([mesh]) => mesh));

function fire(path) {
  if (!path?.startsWith("environment/decorations/light_sources/")) return;
  if (templates.has(path)) return templates.get(path);
  const fixture = fixturesByTemplate.get(path.split("/").at(-1).split(".")[0]);
  if (!fixture) return;
  const [mesh, kind, scale = 1] = fixture;
  const { chunks } = readResource(game, path);
  const state = chunks.find((c) => c.className === "CGameplayLightComponent")?.properties;
  const light = chunks.find(
    (c) =>
      c.className === "CPointLightComponent" && c.properties.envColorGroup === "ECG_FX_FireLight",
  )?.properties;
  const value =
    state?.isLightOn && !state.isCityLight && light?.brightness > 0 && light.isEnabled !== false
      ? { mesh, kind, scale, point: light.transform.position, hide: light.autoHideDistance }
      : undefined;
  templates.set(path, value);
  return value;
}

// The inventory lists only surviving meshes. Join it to the same quantized matrices the app draws.
function fixtures(folder) {
  const models = read(join(folder, "inventory.json"));
  const { headers, packed } = read(join(folder, "buildings.json"));
  const bytes = gunzipSync(Buffer.from(packed, "base64"));
  const layers = new Map();
  let offset = 0;
  for (const [i, [tier, count, vertices, corners]] of headers.entries()) {
    const { name, instances } = models[i];
    if (count !== instances.length || corners < 3 || !vertices) throw Error("Invalid mesh " + name);
    if (tier === 0 && meshes.has(name)) {
      for (const [index, [file, ...xyz]] of instances.entries()) {
        if (
          /interior|underground|cave|lights_off|layers_to_hide|hide_while|quests\/|(?:^|\/)q\d+/.test(
            file,
          )
        )
          continue;
        const matrix = Array.from({ length: 12 }, (_, j) =>
          bytes.readInt32LE(offset + 48 * index + 4 * j),
        );
        if (xyz.some((n, k) => Math.round(n * 100) !== matrix[9 + k]))
          throw Error("Stale inventory " + file);
        if (!layers.has(file)) layers.set(file, new Map());
        const layer = layers.get(file);
        const key = [name, ...matrix.slice(9)].join();
        layer.set(key, layer.has(key) ? undefined : matrix);
      }
    }
    offset += count * 48 + vertices * 12 + corners * 2;
  }
  if (offset !== bytes.length) throw Error("Invalid buildings file " + folder);
  return layers;
}

function lights(id) {
  const { dir, folder } = world(game, id, source, root);
  const rows = new Map();
  for (const [file, layer] of fixtures(folder)) {
    for (const { properties } of readResource(game, dir + file).chunks) {
      const fireSource = fire(properties.template?.import);
      const origin = properties.transform?.position;
      if (!fireSource || !origin) continue;
      const { mesh, kind, scale, point, hide } = fireSource;
      const key = [mesh, ...[origin.x, origin.y, origin.z].map((v) => Math.round(v * 100))].join();
      const m = layer.get(key);
      if (!m) continue;
      // The rotation/scale basis uses ten-thousandths, the translation centimetres.
      const xyz = [0, 1, 2].map((axis) =>
        Math.round(
          m[9 + axis] +
            (point.x * m[axis] + point.y * m[3 + axis] + point.z * m[6 + axis]) / (100 * scale),
        ),
      );
      const row = [...xyz, kind, hide];
      if (!row.every(Number.isSafeInteger) || hide <= 0) throw Error("Invalid light " + file);
      rows.set(xyz.join(), row);
    }
  }
  console.log(id, rows.size);
  return [...rows.values()].flat();
}

try {
  const data = Object.fromEntries(regions.map(({ id }) => [id, lights(id)]));
  const { code, errors } = await format(output, JSON.stringify(data));
  if (errors.length) throw Error(errors[0].message);
  writeFileSync(output, code);
} finally {
  game.close();
}
