import { isBuilding, type Plan } from "../interiors/plans.ts";
import { openPack, type Pack, PackError } from "./pack.ts";
import type { PatchMesh } from "./terrain.ts";

export async function loadUnderground(url: string, signal: AbortSignal): Promise<Pack> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new PackError("missing underground geometry");
  return openPack(await response.arrayBuffer());
}

interface Shape {
  vertices: Float32Array;
  indices: Uint16Array;
  finish: number;
}

export function roomInBuilding(plan: Plan): boolean {
  return (
    isBuilding(plan) ||
    plan.interiors.some(({ source }) =>
      /\/(?:buildings|interior_areas?|auction_house|everec_villa[^/]*)\.w2l$/.test(
        source.depotPath,
      ),
    )
  );
}

function library(pack: Pack) {
  const table = pack.read("table", "u32");
  const vertices = pack.read("vertices", "i16");
  const indices = pack.read("indices", "u16");
  const known = new Map<number, Shape>();
  return (id: number): Shape => {
    const match = known.get(id);
    if (match) return match;
    const at = id * 5;
    const v = table[at]!,
      i = table[at + 1]!,
      count = table[at + 2]!,
      size = table[at + 3]!;
    if (
      id < 0 ||
      at + 4 >= table.length ||
      v + count * 3 > vertices.length ||
      size % 3 ||
      i + size > indices.length
    )
      throw new PackError("bad underground model");
    const points = new Float32Array(count * 3);
    for (let axis = 0; axis < 3; axis++) {
      let last = 0;
      for (let j = 0; j < count; j++) {
        last = ((last + vertices[v + axis * count + j]!) << 16) >> 16;
        points[3 * j + axis] = last * 0.01;
      }
    }
    const corners = indices.slice(i, i + size);
    let last = 0;
    for (let j = 0; j < size; j++) {
      last = (last + corners[j]!) & 65535;
      if (last >= count) throw new PackError("bad underground triangle");
      corners[j] = last;
    }
    const result = { vertices: points, indices: corners, finish: table[at + 4]! };
    known.set(id, result);
    return result;
  };
}

// Transform only the selected plan. Repeated arches, masonry and props share the same source.
export function rooms(
  pack: Pack,
  plan: Plan,
  level: number,
  edge: (x: number, y: number) => number,
): (PatchMesh & { elevation: number; descent: boolean }) | undefined {
  if (!pack.has(plan.id)) return undefined;
  let places = pack.read(plan.id, "i32");
  if (pack.has("placements")) {
    const all = pack.read("placements", "i32");
    const [offset = -1, size = -1] = places;
    if (places.length !== 2 || offset < 0 || offset % 13 || size < 0 || offset + size > all.length)
      throw new PackError("bad underground range");
    places = all.subarray(offset, offset + size);
  }
  if (places.length % 13) throw new PackError("incomplete underground placement");
  const read = library(pack);
  const floors = plan.levels[level]!;
  const house = roomInBuilding(plan);
  const zones = floors.map((f) => ({
    x: f.centre.x,
    y: f.centre.y,
    z: (f.minZ + f.maxZ) * 0.5,
    low: f.minZ,
    high: f.maxZ,
  }));
  // In the cave layers, a descent can exceed two ceiling clearances on one map.
  // Mixed dungeon layers also stack floor slabs as roofs, so keep their storey cuts.
  const centres = zones.map((f) => f.z);
  const descent =
    !house &&
    Math.max(...centres) - Math.min(...centres) > 2 * 3.65 &&
    plan.interiors.every(({ source }) =>
      /\/(?:caves|minimap_triggers)\.w2l$/.test(source.depotPath),
    );
  const elevation = zones.reduce((sum, f) => sum + f.z, 0) / zones.length;
  const lower = Math.min(...zones.map((f) => f.low)) - 2;
  const upper = Math.max(...zones.map((f) => f.high)) + (house ? -0.3 : 0.5);
  // At Lornruk the seaward cliff hides the tunnel bed's end caps and the wall's outer flange.
  const lighthouse = plan.id === "13DA5319-46E945BE-BE6F86B3-C79F6BD2";
  let tunnel: Int32Array | undefined;
  let count = 0,
    size = 0;
  for (let at = 0; at < places.length; at += 13) {
    const model = read(places[at]!);
    if (lighthouse && model.finish === 4) tunnel = places.subarray(at + 1, at + 13);
    count += model.vertices.length / 3;
    size += model.indices.length;
  }
  if (!size) return undefined;
  if (count > 6000000) throw new PackError("oversized underground level");
  const points = new Float32Array(count * 4);
  const normals = new Int8Array(points.length);
  const indices = new Uint32Array(size);
  let used = 0,
    n = 0;
  for (let at = 0; at < places.length; at += 13) {
    const { vertices, indices: corners, finish } = read(places[at]!);
    const m = places.subarray(at + 1, at + 13);
    const start = used;
    let low = Infinity,
      high = -Infinity;
    for (let j = 0; j < vertices.length; j += 3) {
      const u = vertices[j]! * 0.0001,
        v = vertices[j + 1]! * 0.0001,
        w = vertices[j + 2]! * 0.0001;
      const x = m[9]! * 0.01 + u * m[0]! + v * m[3]! + w * m[6]!;
      const y = m[10]! * 0.01 + u * m[1]! + v * m[4]! + w * m[7]!;
      const z = m[11]! * 0.01 + u * m[2]! + v * m[5]! + w * m[8]!;
      low = Math.min(low, z);
      high = Math.max(high, z);
      const p = used++ * 4;
      points[p] = x;
      points[p + 1] = y;
      points[p + 2] = z - elevation;
      points[p + 3] = finish;
      // The tunnel bed extends 5.77 m either side of its axis, past the surrounding rock.
      if (finish === 4) normals[p + 3] = Math.round(vertices[j + 1]! * 20);
      let reach = edge(x, y);
      if (tunnel) {
        const dx = x - tunnel[9]! * 0.01;
        const dy = y - tunnel[10]! * 0.01;
        const side = (dx * tunnel[3]! + dy * tunnel[4]!) * 0.0001;
        // Distances include the 2.2 m rock margin kept around the pictured floor.
        reach = Math.max(reach, -side - 2.65);
        if (finish === 4) reach = Math.max(reach, Math.abs(vertices[j]!) - 8.6);
      }
      if (z < lower || z > upper + 4 || reach > 6) {
        normals[p] = 127;
        continue;
      }
      let nearest = Infinity,
        centre = elevation;
      for (const f of zones) {
        const outside = descent ? Math.max(0, f.low - z, z - f.high) : 0;
        const d = (x - f.x) ** 2 + (y - f.y) ** 2 + (6 * outside) ** 2;
        if (d < nearest) {
          nearest = d;
          centre = f.z;
        }
      }
      normals[p] = Math.max(-126, Math.min(126, reach * 16));
      const ceiling = house ? Math.min(upper, centre + 0.96) : Math.min(upper, centre + 3.65);
      normals[p + 1] =
        descent && (finish === 1 || finish === 4)
          ? 0
          : Math.max(-127, Math.min(127, (z - ceiling + 3.65) * 10));
    }
    // Low objects like chests and stair treads keep their sides when a taller wall is cut.
    if (finish !== 4 && !(descent && finish === 1) && high - low < 1.55)
      for (let j = start; j < used; j++) normals[j * 4 + 3] = 127;
    for (let j = 0; j < corners.length; j += 3) {
      const a = start + corners[j]!,
        b = start + corners[j + 1]!,
        c = start + corners[j + 2]!;
      if (Math.min(normals[4 * a]!, normals[4 * b]!, normals[4 * c]!) > 55) continue;
      if (!descent && Math.min(normals[4 * a + 1]!, normals[4 * b + 1]!, normals[4 * c + 1]!) > 36)
        continue;
      indices[n++] = a;
      indices[n++] = b;
      indices[n++] = c;
    }
    if (!n || indices[n - 1]! < start) used = start;
  }
  if (n === 0) return undefined;
  if (!house) trimCeilings(points, normals, used, descent);
  return {
    points: points.subarray(0, used * 4),
    normals: normals.subarray(0, used * 4),
    indices: indices.subarray(0, n),
    elevation,
    descent,
  };
}

// A single trigger can include an entire descent. Follow its authored floor pieces downhill.
function trimCeilings(points: Float32Array, normals: Int8Array, used: number, descent: boolean) {
  const cells = new Map<number, number>();
  const key = (i: number) => Math.floor(points[i]! / 2) + 65536 * Math.floor(points[i + 1]! / 2);
  for (let i = 0; i < used * 4; i += 4) {
    if (points[i + 3] !== 1 && points[i + 3] !== 4) continue;
    if (normals[i]! > (descent ? 6 : 12) || normals[i + 1]! > 16) continue;
    if (descent && points[i + 3] === 4 && Math.abs(normals[i + 3]!) > 68) continue;
    const cell = key(i);
    cells.set(cell, Math.max(cells.get(cell) ?? -Infinity, points[i + 2]!));
  }
  if (cells.size < 3) return;
  const heights = new Map<number, number>();
  const radius = descent ? 3 : 1;
  for (let i = 0; i < used * 4; i += 4) {
    if (normals[i] === 127) continue;
    const cell = key(i);
    let z = heights.get(cell);
    if (z === undefined) {
      let sum = 0,
        weight = 0;
      for (let y = -radius; y <= radius; y++)
        for (let x = -radius; x <= radius; x++) {
          const sample = cells.get(cell + x + 65536 * y);
          if (sample === undefined) continue;
          const proximity = 1 / (1 + x * x + y * y);
          const w = descent ? proximity * proximity : proximity;
          sum += w * sample;
          weight += w;
        }
      z = weight ? sum / weight : Infinity;
      heights.set(cell, z);
    }
    const above = points[i + 2]! - z;
    if (descent) {
      // Keep the bed continuous where trigger volumes overlap and remove rock above it.
      if (Number.isFinite(z) && points[i + 3] !== 1 && points[i + 3] !== 4)
        normals[i + 1] = Math.max(-127, Math.min(127, 10 * (above + 1.65)));
    } else if (above < 8)
      normals[i + 1] = Math.min(127, Math.max(normals[i + 1]!, 10 * (above + 1.28)));
  }
}
