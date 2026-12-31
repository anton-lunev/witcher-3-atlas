import { readResource } from "../../../extract/cr2w.ts";
import { foliage } from "../../plants.mjs";

export const SIDE = 1024;

function inside(points, x, y) {
  let odd = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const a = points[i],
      b = points[j];
    if (a.Y > y !== b.Y > y && x < a.X + ((b.X - a.X) * (y - a.Y)) / (b.Y - a.Y)) odd = !odd;
  }
  return odd;
}

// Crookback Bog has its own fog trigger, apart from the lowland fog of the rivers and mires.
export function bog(game, { dir }) {
  const { chunks } = readResource(game, dir + "global_ambient_fx/area_fx.w2l");
  const zones = chunks
    .filter(
      (c) =>
        c.className === "CTriggerAreaComponent" &&
        chunks[c.parent].properties.effectName === "q105_swamp_fog",
    )
    .map((c) => c.properties.worldPoints);
  if (!zones.length) throw Error("Missing the fog trigger of Crookback Bog");
  return (x, y) => zones.some((points) => inside(points, x, y));
}

export const deadwood = /\/dry_forest\/dry_(?:tree|bush)[^/]*\.srt$/;
export const deadBush = /\/dry_forest\/dry_bush[^/]*\.srt$/;
export const reeds =
  /\/(?:marsh_(?!clump)[^/]*|cattail(?:_dry|_fresh)?|water_dry(?:_bend|_dead)?|water_furry(?:_bend)?)\.srt$/;
export const crops = /\/vegetables\/(?:potato|sunflower_cluster)[^/]*\.srt$/;

const KINDS = [
  ["reeds", reeds],
  ["crops", crops],
  ["dry", /\/(?:dry_high|dry_thin|weed_dry_high|shrub_withered_low|artemisia)\.srt$/],
  ["wheat", /\/dry_high\.srt$/],
  ["grass", /\/(?:grass4|green_low|green_med|low_thick[^/]*|common_low[^/]*|low_flowering)\.srt$/],
  ["wood", /\/(?:fern[^/]*|shrub_forest_low|leaves_brown_scattered)\.srt$/],
  ["flowers", /\/(?:flowers_(?!anemone)[^/]*|crownbeard|chamomile_small)\.srt$/],
  ["herbs", /\/(?:clover|blue_geranium|flowers_anemone|heather_bush|shrub_blue_low)\.srt$/],
  [
    "trees",
    /\/trees\/(?!dry_forest|hedge|grape)[^/]+\/(?![^/]*(?:low|mugo|branch|stump))[^/]*\.srt$/,
  ],
];

// The number of authored plants in every cell of the cover grid, from the southwest corner.
export function census(game, region) {
  const counts = Object.fromEntries(KINDS.map(([kind]) => [kind, new Uint16Array(SIDE ** 2)]));
  const kinds = new Map();
  for (const [path, x, y] of foliage(game, readResource, region.dir)) {
    if (!kinds.has(path))
      kinds.set(
        path,
        KINDS.filter(([, test]) => test.test(path)).map(([kind]) => counts[kind]),
      );
    const i = Math.floor(((x - region.x) / region.size) * SIDE),
      j = Math.floor(((y - region.y) / region.size) * SIDE);
    if (i < 0 || j < 0 || i >= SIDE || j >= SIDE) continue;
    for (const grid of kinds.get(path)) grid[j * SIDE + i]++;
  }
  return counts;
}
