import { hiddenAtStart, hiddenLayerGroups } from "../../../extract/collectibles.ts";
import { readResource } from "../../../extract/cr2w.ts";
import { fnv1a64 } from "../../../extract/textures.ts";
import { atmosphere as weather, inside } from "../../habitats.mjs";
import { sector } from "../../placements.mjs";
import { relief } from "../skellige/ground.mjs";
import { SIDE, bog, census } from "./ecology.mjs";

const MIST =
  /\/(?:p_fog_rolling_large_(?:spot|area)|p_mist_over_water_area_(?:large|small)|fog_witch_village|swamps_waterfall_mist|spawning_pools_fog|mq1060_smoke_ambient)\.w2p$/;
const SMOKE = /\/chimney_smoke[^/]*\.w2p$/;

// Emitters of the visible layers, without the ones in caves under the surface.
function emitters(game, region) {
  const { dir, x, y, size } = region;
  const ids = new Map(
    game
      .list(".w2p")
      .map(({ entry: { path } }) => [fnv1a64(Buffer.from(path.replaceAll("/", "\\"))), path]),
  );
  const hidden = hiddenLayerGroups(game).filter((path) => path.startsWith(dir));
  const height = relief(game, region);
  const found = [];
  for (const { entry } of game.list(".w2l")) {
    const file = entry.path;
    if (!file.startsWith(dir) || file.includes("/quests/") || hiddenAtStart(file, hidden)) continue;
    for (const c of readResource(game, file).chunks) {
      if (c.className !== "CSectorData") continue;
      for (const { path, matrix: m } of sector(c, ids, 10)) {
        if (!path || !(MIST.test(path) || SMOKE.test(path))) continue;
        if (m[9] < x || m[10] < y || m[9] >= x + size || m[10] >= y + size) continue;
        if (m[11] < height(m[9], m[10]) - 3) continue;
        found.push({ path, x: m[9], y: m[10] });
      }
    }
  }
  return found;
}

function distanceToEdge(points, x, y) {
  let nearest = Infinity;
  let a = points.at(-1);
  for (const b of points) {
    const dx = b.X - a.X,
      dy = b.Y - a.Y;
    const t = ((x - a.X) * dx + (y - a.Y) * dy) / (dx * dx + dy * dy || 1);
    const u = Math.max(0, Math.min(1, t));
    nearest = Math.min(nearest, Math.hypot(x - a.X - u * dx, y - a.Y - u * dy));
    a = b;
  }
  return nearest;
}

// Fyke Isle's fog rises to the tower. Crookback's hugs the ground under the trees.
function banks(game, region, height, { planes, side, step }) {
  const file = region.dir + "env_global_pbr/env_nml/env_nml_swamp/env_nml_swamp.w2l";
  for (const { className, properties } of readResource(game, file).chunks) {
    if (className !== "CAreaEnvironmentComponent") continue;
    const { worldPoints, boundingBox, blendingDistance, environmentDefinition } = properties;
    const fyke = environmentDefinition?.import.endsWith("/env_mist_q106.env");
    if (!fyke && !environmentDefinition?.import.endsWith("/env_nml_swamps_v1_a_ps4_flat24.env"))
      continue;
    const { Min, Max } = boundingBox;
    const plane = planes[fyke ? 3 : 0];
    for (let j = 0; j < side; j++) {
      const y = region.y + (side - j - 0.5) * step;
      if (y < Min.Y - blendingDistance || y > Max.Y + blendingDistance) continue;
      for (let i = 0; i < side; i++) {
        const x = region.x + (i + 0.5) * step;
        if (x < Min.X - blendingDistance || x > Max.X + blendingDistance) continue;
        const z = height(x, y);
        if (z < Min.Z || z > Max.Z) continue;
        const distance = inside(worldPoints, x, y) ? 0 : distanceToEdge(worldPoints, x, y);
        const t = Math.max(0, 1 - distance / blendingDistance);
        const at = j * side + i;
        const strength = (fyke ? 150 : 185) * t * t * (3 - 2 * t);
        plane[at] = Math.max(plane[at], Math.round(strength));
      }
    }
  }
}

export function atmosphere({ game, region }) {
  const sources = emitters(game, region);
  const swamp = bog(game, region);
  const { reeds } = census(game, region);
  const height = relief(game, region);
  return weather(
    { game, region },
    {
      layers: ["global_ambient_fx/area_fx.w2l"],
      paint({ planes, mark, side, step }) {
        banks(game, region, height, { planes, side, step });
        for (const { path, x, y } of sources)
          if (MIST.test(path)) mark(x, y, 3, 70, 230);
          else mark(x, y, 1, 60, 120);
        // Wet ground is the low part of the bog and the dense reed beds elsewhere.
        const cell = region.size / SIDE;
        for (let j = 0; j < SIDE; j++)
          for (let i = 0; i < SIDE; i++) {
            const x = region.x + (i + 0.5) * cell,
              y = region.y + (j + 0.5) * cell;
            const inBog = swamp(x, y);
            if (!inBog && reeds[j * SIDE + i] < 12) continue;
            const z = height(x, y);
            if (z > 1.6 || z < -2.5) continue;
            const at =
              (side - 1 - Math.floor((y - region.y) / step)) * side +
              Math.floor((x - region.x) / step);
            planes[2][at] = Math.min(255, planes[2][at] + (inBog ? 40 : 9));
          }
      },
    },
  );
}
