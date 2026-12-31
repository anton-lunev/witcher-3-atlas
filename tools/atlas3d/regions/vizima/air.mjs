import { readResource } from "../../../extract/cr2w.ts";
import { effectPaths } from "../../habitats.mjs";
import { sector } from "../../placements.mjs";

// The game hangs mist over the fountain and faint smoke in the courtyard. The other emitters are
// indoors. The grid cells are 14 m wide, so the values stay low where they reach the roofs.
export function atmosphere({ game, region }) {
  const layer = (name) => readResource(game, region.dir + name).chunks;
  const yard = layer("building_sketch/wyzima_castle_sketch.w2l").find(
    (c) => c.className === "CTriggerAreaComponent",
  ).properties.worldPoints;
  const [left, right] = [Math.min(...yard.map((p) => p.X)), Math.max(...yard.map((p) => p.X))];
  const [south, north] = [Math.min(...yard.map((p) => p.Y)), Math.max(...yard.map((p) => p.Y))];
  const paths = effectPaths(game);
  const sources = sector(
    layer("wyzima_castle/fx.w2l").find((c) => c.className === "CSectorData"),
    paths,
    10,
  ).filter(({ matrix: m }) => m[9] > left && m[9] < right && m[10] > south && m[10] < north);
  const side = 256,
    step = region.size / side;
  const data = Buffer.alloc(side * side * 4);
  for (const { path, matrix: m } of sources) {
    const [channel, strength] = path?.includes("/mist_over_water/")
      ? [3, 230]
      : path?.includes("/smoke_ambient_")
        ? [1, 110]
        : [];
    if (channel === undefined) continue;
    const u = (m[9] - region.x) / step - 0.5,
      v = side - 0.5 - (m[10] - region.y) / step;
    for (let j = Math.floor(v); j <= Math.floor(v) + 1; j++)
      for (let i = Math.floor(u); i <= Math.floor(u) + 1; i++) {
        const near = Math.max(0, 1 - Math.hypot(i - u, j - v) / 1.3);
        const at = 4 * (j * side + i) + channel;
        data[at] = Math.max(data[at], Math.round(strength * near));
      }
  }
  return data;
}
