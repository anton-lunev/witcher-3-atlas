import { isDeepStrictEqual } from "node:util";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { floorContainerRows } from "../../src/data/catalog-files.ts";
import { findPlan, isBuilding } from "../../src/interiors/plans.ts";
import { sceneLoot } from "../../src/interiors/scene-loot.ts";
import { parseResource } from "../extract/cr2w.ts";
import { openGame } from "../extract/game.ts";
import { centimetres } from "../extract/herbs.ts";
import { interiorTextures } from "../extract/interiors.ts";
import { alphaOf, locateOnPicture } from "../extract/plan-levels.ts";
import { openTextureCache } from "../extract/textures.ts";
import { contentHash } from "../hash.ts";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const [, , installation, root = "reference/atlas3d/source"] = process.argv;
if (!installation)
  throw Error("Usage: node tools/atlas3d/verify-containers.mjs GAME_DIRECTORY [ATLAS_DIRECTORY]");
const atlas = read(join(root, "atlas.json"));
const issues = [];
const totals = [];
const game = openGame(installation);
const textures = openTextureCache(game.textureCache);
const known = interiorTextures(textures);

function verify({ id, manifest }) {
  const path = join(root, manifest),
    { files } = read(path);
  const get = (name) => read(join(dirname(path), files[name]));
  const full = get("containers"),
    featured = get("featuredContainers"),
    rows = get("containerFloors"),
    rooms = get("interiors");
  const sites = get("features").features,
    features = new Map(sites.map((f) => [f.id, f]));
  const featuredById = new Map(featured.containers.map((c) => [c.id, c]));
  const floors = rooms.interiors.flatMap((i) => i.floors),
    owners = new Map(rooms.interiors.flatMap((i) => i.floors.map((f) => [f.id, i.id])));
  const pictures = new Map();
  function pictureOf(floor) {
    if (!pictures.has(floor.id)) {
      const entry = known.get(floor.name.toLowerCase());
      if (!entry) issues.push([id, floor.id, "missing picture"]);
      pictures.set(floor.id, entry && { floor, picture: alphaOf(textures.decode(entry)) });
    }
    return pictures.get(floor.id);
  }
  if (!isDeepStrictEqual(rows, floorContainerRows(full))) issues.push([id, "floor index"]);
  const stats = {
    id,
    containers: full.containers.length,
    indoor: rows.length,
    chests: 0,
    building: 0,
    dungeon: 0,
    noImage: 0,
    linked: 0,
    unassigned: 0,
    wrongFloor: 0,
  };
  for (const [at, containers] of Object.entries(
    Object.groupBy(full.containers, (c) => c.source.layer),
  )) {
    const layer = full.layers[at];
    const { bytes, bundle } = game.load(layer.depotPath);
    if (contentHash(bytes) !== layer.contentHash || bundle !== layer.bundle)
      issues.push([id, layer.depotPath, "source"]);
    const { chunks } = parseResource(bytes, layer.depotPath);
    for (const c of containers) {
      const chunk = chunks[c.source.chunk],
        point = chunk?.properties.transform?.position;
      if (
        !point ||
        chunk.className !== c.className ||
        ["x", "y", "z"].some((k) => centimetres(point[k]) !== c.position[k])
      ) {
        issues.push([id, c.id, "placement", point, c.position]);
        continue;
      }
      const floor = locateOnPicture(floors, pictureOf, point),
        ref = full.floors[c.floor];
      if (floor?.id !== ref?.floor || owners.get(floor?.id) !== ref?.interior)
        issues.push([id, c.id, "room", floor?.id, ref]);
      if (c.notable || c.pins) {
        const copy = featuredById.get(c.id);
        if (
          !copy ||
          !isDeepStrictEqual(copy.pins, c.pins) ||
          !isDeepStrictEqual(copy.position, c.position) ||
          !isDeepStrictEqual(featured.floors[copy.floor], ref)
        )
          issues.push([id, c.id, "featured"]);
        featuredById.delete(c.id);
      }
      if (c.kind === "chest") {
        stats.chests++;
        if (floor) {
          const plan = findPlan(rooms, floor.id);
          if (!plan || !plan.levels.some((level) => level.includes(floor))) stats.noImage++;
          else if (isBuilding(plan)) stats.building++;
          else stats.dungeon++;
        }
      }
      if (floor && c.pins) {
        stats.linked++;
        if (c.pins.every((pin) => !features.get(pin)?.floorId)) stats.unassigned++;
        else if (!c.pins.some((pin) => features.get(pin)?.floorId === floor.id)) stats.wrongFloor++;
        const plan = findPlan(rooms, floor.id);
        for (const file of [featured, full]) {
          const surface = sceneLoot(sites, file, undefined);
          const markers = sceneLoot(sites, file, plan);
          for (const alias of c.pins) {
            const site = surface.find((p) => p.id === alias);
            if (site?.floorId !== floor.id || site.position !== features.get(alias)?.position)
              issues.push([alias, c.id, "surface pin"]);
            const pin = markers.find((p) => p.id === alias);
            if (pin?.floorId !== floor.id || !isDeepStrictEqual(pin.position, c.position))
              issues.push([alias, c.id, "cutaway pin"]);
          }
        }
      }
    }
  }
  if (featuredById.size) issues.push([id, "unexpected featured", featuredById.size]);
  totals.push(stats);
}

try {
  for (const region of atlas.regions) verify(region);
} finally {
  textures.close();
  game.close();
}
console.table(totals);
console.log(read(join(root, atlas.coverage)).sources.find((s) => s.family === "containers"));
console.log("Issues", issues.length, issues.slice(0, 10));
if (issues.length) process.exitCode = 1;
