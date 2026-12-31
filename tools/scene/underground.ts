import { readJson } from "../read-json.ts";
import type { Section } from "./container.ts";

interface Model {
  name: string;
  points: Array<[number, number, number]>;
  indices: number[];
}

const finish = (name: string): number =>
  name.includes("no_floor")
    ? 0
    : name === "cave_terrain_tunnel"
      ? 4
      : /wood|barrel|crate|beam|plank|timber|ladder|scaffold|board|support|chest/.test(name)
        ? 2
        : /brick|sewer|masonry|pavement|crypt|prison|stone_wall/.test(name)
          ? 3
          : /floor|ground|mud|sand|gravel|path|basement_dirt|cave_terrain/.test(name)
            ? 1
            : 0;

// Clip distances interpolate between vertices. A 20 m edge can span a whole bend in the cave.
function splitBed({ name, points, indices }: Model): Model {
  if (!name.includes("cave_terrain")) return { name, points, indices };
  const midpoints = new Map<number, number>();
  const faces: number[] = [];
  const length2 = (i: number, j: number) => {
    const a = points[i]!,
      b = points[j]!;
    return (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  };
  function split(a: number, b: number, c: number): void {
    const ab = length2(a, b),
      bc = length2(b, c),
      ca = length2(c, a);
    if (Math.max(ab, bc, ca) <= 1.6 ** 2) {
      faces.push(a, b, c);
      return;
    }
    if (bc > ab && bc >= ca) [a, b, c] = [b, c, a];
    else if (ca > ab) [a, b, c] = [c, a, b];
    const key = Math.min(a, b) * 65536 + Math.max(a, b);
    let mid = midpoints.get(key);
    if (mid === undefined) {
      const u = points[a]!,
        v = points[b]!;
      mid = points.length;
      if (mid >= 65536) throw Error("Oversized underground mesh " + name);
      points.push([(u[0] + v[0]) / 2, (u[1] + v[1]) / 2, (u[2] + v[2]) / 2]);
      midpoints.set(key, mid);
    }
    split(a, mid, c);
    split(mid, b, c);
  }
  for (let i = 0; i < indices.length; i += 3) split(indices[i]!, indices[i + 1]!, indices[i + 2]!);
  return { name, points, indices: faces };
}

// Keep a single copy of each local mesh, even across unrelated cave systems.
export function underground(file: string): Record<string, Section> {
  const { models: source, plans } = readJson(file) as {
    models: Model[];
    plans: Record<string, number[][]>;
  };
  const models = source.map((model) => {
    if (
      model.points.length > 65536 ||
      model.indices.length % 3 ||
      model.points.some(
        (p) =>
          p.length !== 3 ||
          p.some((v) => !Number.isFinite(v) || Math.abs(Math.round(v * 100)) > 32767),
      ) ||
      model.indices.some((i) => !Number.isSafeInteger(i) || i < 0 || i >= model.points.length)
    )
      throw Error("Invalid underground mesh " + model.name);
    return splitBed(model);
  });
  const vertices = new Int16Array(models.reduce((n, m) => n + m.points.length * 3, 0));
  const indices = new Uint16Array(models.reduce((n, m) => n + m.indices.length, 0));
  const table: number[] = [];
  let v = 0;
  let i = 0;
  for (const { name, points, indices: corners } of models) {
    table.push(v, i, points.length, corners.length, finish(name));
    for (let axis = 0; axis < 3; axis++) {
      let last = 0;
      for (const point of points) {
        const value = Math.round(point[axis]! * 100);
        vertices[v++] = value - last;
        last = value;
      }
    }
    let last = 0;
    for (const index of corners) {
      indices[i++] = index - last;
      last = index;
    }
  }
  const sections: Record<string, Section> = {
    table: { type: "u32", data: Uint32Array.from(table) },
    vertices: { type: "i16", data: vertices },
    indices: { type: "u16", data: indices },
  };
  // Keep a single compressed stream instead of starting hundreds of decompressors on entry.
  const placements = new Int32Array(
    Object.values(plans).reduce((n, rows) => n + rows.length * 13, 0),
  );
  sections["placements"] = { type: "i32", data: placements };
  let offset = 0;
  for (const [id, entries] of Object.entries(plans)) {
    const data = placements.subarray(offset, offset + entries.length * 13);
    for (const [at, row] of entries.entries()) {
      if (!models[row[0]!] || row.length !== 13 || !row.every(Number.isFinite))
        throw Error("Invalid underground placement " + id);
      data[at * 13] = row[0]!;
      for (let j = 1; j <= 12; j++)
        data[at * 13 + j] = Math.round(row[j]! * (j < 10 ? 10000 : 100));
    }
    sections[id] = { type: "i32", data: Int32Array.of(offset, data.length), gzip: false };
    offset += data.length;
  }
  return sections;
}
