import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { distanceToPolygon } from "../../src/interiors/model.ts";
import { isBuilding, plansOf } from "../../src/interiors/plans.ts";

const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const cave = /cave|dungeon|grotto|tunnel|crypt|catacomb|tomb|(?:^|_)mine(?:_|\.)/i;
const reach = 6;

function mappedPlans(source, id) {
  const region = read(join(source, "atlas.json")).regions.find((r) => r.id === id);
  if (!region) throw Error("Missing region " + id);
  const manifest = join(source, region.manifest);
  const path = read(manifest).files.interiors;
  if (!path) return [];
  const index = read(join(dirname(manifest), path));
  return plansOf(index).filter((plan) => !isBuilding(plan) && plan.levels.length);
}

// Zero surface words mark terrain cutouts. Use native samples so narrow mouths survive.
function cutouts(game, { dir, count, res }) {
  const side = count * res;
  const remaining = new Set();
  for (let ty = 0; ty < count; ty++)
    for (let tx = 0; tx < count; tx++) {
      const path = dir + "terrain_tiles/tile_" + ty + "_x_" + tx + "_res" + res + ".w2ter.2.buffer";
      const bytes = game.read(path);
      if (bytes.length !== 2 * res * res) throw Error("Invalid control map " + path);
      for (let i = 0; i < bytes.length; i += 2) {
        if (bytes[i] || bytes[i + 1]) continue;
        const row = ty * res + Math.floor(i / (2 * res));
        remaining.add(row * side + tx * res + ((i / 2) % res));
      }
    }
  const groups = [];
  for (const start of remaining) {
    const cells = [start];
    const rim = new Set();
    remaining.delete(start);
    for (const at of cells) {
      const column = at % side;
      const visit = (next) => {
        if (remaining.delete(next)) cells.push(next);
        else rim.add(next);
      };
      if (column > 0) visit(at - 1);
      if (column < side - 1) visit(at + 1);
      if (at >= side) visit(at - side);
      if (at < side * (side - 1)) visit(at + side);
    }
    for (const at of cells) rim.delete(at);
    if (rim.size) groups.push({ cells, rim });
  }
  return groups;
}

function elevation(game, { dir, count, res, low, high }) {
  const tiles = new Map();
  return (at) => {
    const i = at % (count * res);
    const j = Math.floor(at / (count * res));
    const tile = Math.floor(j / res) + "_x_" + Math.floor(i / res);
    if (!tiles.has(tile)) {
      const path = dir + "terrain_tiles/tile_" + tile + "_res" + res + ".w2ter.1.buffer";
      tiles.set(tile, Buffer.from(game.read(path)));
    }
    const sample = tiles.get(tile).readUInt16LE(2 * ((j % res) * res + (i % res)));
    return low + ((high - low) * sample) / 65535;
  };
}

function nearest(plans, point) {
  let best;
  for (const plan of plans) {
    const pin = plan.entrances
      .map(({ position, featureId, level }) => ({
        distance: Math.hypot(point.x - position.x, point.y - position.y),
        featureId,
        level,
      }))
      .filter(({ distance }) => distance <= reach)
      .sort((a, b) => a.distance - b.distance)[0];
    for (const floor of pin ? plan.levels[pin.level] : plan.levels.flat()) {
      const vertical = Math.max(0, point.z - floor.maxZ, floor.minZ - point.z);
      const distance = Math.hypot(distanceToPolygon(floor.footprint, point), vertical);
      // Prefer a linked game pin. Otherwise check the floor height to reject gaps over deep chambers.
      if (!pin && (distance > reach || !cave.test(floor.image.path))) continue;
      const pinDistance = pin?.distance ?? Infinity;
      if (
        !best ||
        pinDistance < best.pinDistance ||
        (pinDistance === best.pinDistance && distance < best.distance)
      )
        best = { floorId: floor.id, featureId: pin?.featureId, distance, pinDistance };
    }
  }
  return best;
}

export function portals(game, world, source = "reference/atlas3d/source") {
  const plans = mappedPlans(source, world.id);
  if (!plans.length) return [];
  const side = world.count * world.res;
  const step = world.size / side;
  const height = elevation(game, world);
  const result = [];
  for (const { cells: samples, rim } of cutouts(game, world)) {
    const area = samples.length * step * step;
    // Reject stray pixels and openings as large as castle courtyards.
    if (area < 2 || area > 160) continue;
    const cells = samples.map((at) => [
      world.x + ((at % side) + 0.5) * step,
      world.y + (Math.floor(at / side) + 0.5) * step,
    ]);
    const x = cells.reduce((sum, cell) => sum + cell[0], 0) / cells.length;
    const y = cells.reduce((sum, cell) => sum + cell[1], 0) / cells.length;
    const z = samples.reduce((sum, at) => sum + height(at), 0) / samples.length;
    const match = nearest(plans, { x, y, z });
    if (!match) continue;
    const bottom = Math.min(...Array.from(rim, height));
    const { floorId, featureId, distance } = match;
    result.push({ x, y, z, bottom, cells, step, floorId, featureId, distance });
  }
  return result.sort((a, b) => a.distance - b.distance);
}
