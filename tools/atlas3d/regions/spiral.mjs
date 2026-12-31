import { feather, repairEdges } from "./spiral/relief.mjs";
import { waterGrid } from "./spiral/water.mjs";
export { atmosphere } from "./spiral/air.mjs";
export { groundCover, paint } from "./spiral/ground.mjs";
export { material, plants, readPlant } from "./spiral/plants.mjs";

// Rooms and caves sealed under the mountain. The basement keeps only what stands above ground.
const underground =
  /^(?:underwater\/|mountains\/(?:elven_ruins|waterfall_ns|interiors|cobweb)\.w2l$)/;
// The city across the lake is built from distant models. These two stand beside their full versions.
const detailed = [
  [1662.15, -853.74],
  [1398.36, -1039.74],
];
const near = (m, [x, y]) => Math.hypot(m[9] - x, m[10] - y) < 1.5;

// Overrides the shared placement filter: true keeps an object, false drops it.
export function placed({ file, name, m }) {
  if (underground.test(file)) return false;
  if (file === "mountains/tower_basement.w2l" && m[11] < 313) return false;
  if (name === "nov_very_rich_dawn_estate_exterior_proxy")
    return !detailed.some((at) => near(m, at));
  if (name === "wyzima_background") return true;
  // The cave set forms the open rock columns of the dark valley and the ice cliffs.
  if (/^cave_(?:wall|stalagmite)/.test(name) && !name.endsWith("_proxy"))
    return /^(?:hole\/|mountains\/(?:blockout|caves|waterfall)\.w2l$)/.test(file) || undefined;
  return undefined;
}

export const exclude = (path) =>
  // Flat black panes that only block light.
  path.endsWith("/poor_houses_parts/cap.w2mesh") ||
  // One small icicle without a material.
  path.endsWith("/icicles_normal.w2mesh");

// Ice shaders carry no colour texture.
export const surface = (path) =>
  /ice_wall/.test(path)
    ? "environment/textures_tileable/snow/ice_cliff.xbm"
    : /ice_flow/.test(path)
      ? "environment/textures_tileable/snow/ice_flat.xbm"
      : path.endsWith("/poor_warehouse_shipyard_front_inner_frozen.w2mesh")
        ? "environment/textures_tileable/plaster/dirty_plaster.xbm"
        : undefined;

export const water = { grid: true };

// The desert's dead trunks and twigs are placed as models. The shared trees all carry green leaves.
export const grows = (asset) => !/\/trees\/(?:dry_forest|deform)\//.test(asset);

// The desert, the dark valley, the frozen city and the shore of the elven city.
export const detail = [
  [-1555, -2545, 260],
  [-660, -2235, 260],
  [1100, -3400, 330],
  [1400, -960, 330],
  [1600, -720, 380],
];

export function refine({ game, region, elevations }) {
  repairEdges(elevations);
  feather(elevations);
  waterGrid(game, region, elevations);
}

export const snowCover = true;
