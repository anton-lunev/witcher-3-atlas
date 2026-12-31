import { readResource } from "../../../extract/cr2w.ts";
import { effectPaths } from "../../habitats.mjs";
import { sector } from "../../placements.mjs";

const side = 256;
// Reach in metres and strength of the authored emitters.
const emitters = [
  [/q311_fog_area_huge\.w2p$/, 150, 0.8],
  [/q311_fog_area_smaller\.w2p$/, 62, 1],
  [/q311_fog_area_even_smaller\.w2p$/, 44, 0.9],
  [/q311_fog_area_spot\.w2p$/, 34, 0.8],
  [/p_mist_subuv_big\.w2p$/, 58, 1],
  [/q311_mountains_fog_over_top(?:_2)?\.w2p$/, 260, 0.75],
  [/q311_clouds_ground\.w2p$/, 200, 0.6],
  [/snow_over_safe_areas\.w2p$/, 60, 0.85],
];
const sand = [
  [/q311_desert_fog_ground\.w2p$/, 170, 1],
  [/q311_desert_fog_mountains\.w2p$/, 420, 1],
  [/sand_storm\.w2p$/, 420, 1],
];

// Strength inside an authored rectangle, fading out over a margin in metres around it.
const box = (points) => {
  const xs = points.map((p) => p.X),
    ys = points.map((p) => p.Y);
  const [a, b, c, d] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return (x, y, margin) =>
    Math.max(0, Math.min(1, 1 + Math.min(x - a, b - x, y - c, d - y) / margin));
};

// Dust hangs over the desert, and mist over the reed valley, the falls and the snowstorm.
export function atmosphere({ game, region }) {
  const load = (file) => readResource(game, region.dir + file).chunks;
  const effect = (file, name) => {
    const chunks = load(file);
    const area = chunks.find(
      (c) =>
        c.className === "CTriggerAreaComponent" &&
        (c.properties.effectName ?? chunks[c.parent]?.properties.effectName) === name,
    );
    if (!area) throw Error("Missing effect area " + name);
    return box(area.properties.worldPoints);
  };
  const quest = "quests/q311_geels/";
  const snow = effect(quest + "underwater_and_eternal_cold/objects/snow_fx.w2l", "spiral_snow");
  const storm = effect(quest + "desert/desert_fx.w2l", "spiral_sand");
  const paths = effectPaths(game);
  const sources = [
    "hole/fog.w2l",
    "mountains/fx.w2l",
    "desert/fx.w2l",
    "elven_city/water.w2l",
    quest + "desert/desert_fx.w2l",
  ].flatMap((file) =>
    load(file)
      .filter((c) => c.className === "CSectorData")
      .flatMap((c) => sector(c, paths, 10)),
  );
  const step = region.size / side;
  const mist = new Float32Array(side * side),
    dust = new Float32Array(side * side);
  const mark = (layer, x, y, reach, strength) => {
    const u = (x - region.x) / step - 0.5,
      v = side - 0.5 - (y - region.y) / step,
      r = reach / step;
    for (let j = Math.max(0, Math.ceil(v - r)); j <= Math.min(side - 1, v + r); j++)
      for (let i = Math.max(0, Math.ceil(u - r)); i <= Math.min(side - 1, u + r); i++) {
        const t = 1 - ((i - u) ** 2 + (j - v) ** 2) / (r * r);
        if (t <= 0) continue;
        const p = j * side + i;
        layer[p] = 1 - (1 - layer[p]) * (1 - strength * t * t * (3 - 2 * t));
      }
  };
  let found = 0;
  for (const { path, matrix } of sources)
    for (const [layer, kinds] of [
      [mist, emitters],
      [dust, sand],
    ]) {
      const kind = kinds.find(([name]) => name.test(path ?? ""));
      if (!kind) continue;
      found++;
      mark(layer, matrix[9], matrix[10], Math.max(step * 1.2, kind[1]), kind[2]);
    }
  if (found < 60) throw Error("Missing Spiral fog emitters");
  const data = Buffer.alloc(side * side * 4);
  for (let j = 0; j < side; j++)
    for (let i = 0; i < side; i++) {
      const p = j * side + i;
      const x = region.x + (i + 0.5) * step,
        y = region.y + (side - j - 0.5) * step;
      data[4 * p + 1] = Math.round(255 * Math.max(dust[p], storm(x, y, 260)));
      data[4 * p + 3] = Math.round(255 * Math.max(mist[p], 0.4 * snow(x, y, 220)));
    }
  return data;
}
