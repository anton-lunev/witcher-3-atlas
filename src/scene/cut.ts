import type { PatchMesh } from "./terrain.ts";

type Sample = { x: number; y: number; z: number; weight: number };

// Trace the actual shell. A plan picture can contain other storeys or unmapped solid rock.
export function rockCut(
  mesh: PatchMesh & { elevation: number },
  bounds: readonly number[],
  surface: (x: number, y: number) => number,
): PatchMesh | undefined {
  const [w = 0, s = 0, e = 0, n = 0] = bounds;
  if (!(w <= e && s <= n)) return undefined;
  const step = Math.max(0.42, (e - w) / 400, (n - s) / 400);
  const left = w - 6,
    bottom = s - 6;
  const width = Math.ceil((e - left + 6) / step) + 1,
    height = Math.ceil((n - bottom + 6) / step) + 1;
  const size = width * height;
  const weights = new Float32Array(size),
    heights = new Float32Array(size);
  const { points, normals } = mesh;
  for (let j = 0; j < points.length; j += 4) {
    if (normals[j]! > 25 || normals[j + 1]! > 34 || normals[j + 1]! < -95) continue;
    const i =
      Math.round((points[j]! - left) / step) + Math.round((points[j + 1]! - bottom) / step) * width;
    if (!weights[i] || heights[i]! < points[j + 2]!) heights[i] = points[j + 2]!;
    weights[i] = 1;
  }
  // Blur elevation with the same weights so the lip follows sloping tunnels across cell boundaries.
  const temp = new Float32Array(size);
  for (const field of [weights, heights]) {
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 1; i < size - 1; i++)
        temp[i] = (field[i - 1]! + 2 * field[i]! + field[i + 1]!) * 0.25;
      for (let i = width; i < size - width; i++)
        field[i] = (temp[i - width]! + 2 * temp[i]! + temp[i + width]!) * 0.25;
    }
  }
  const rim: number[] = [],
    corners: number[] = [];
  // Store local occlusion alongside the clip distances. It only changes when the level changes.
  const directions = [1, -1, width, -width, width - 1, width + 1, -width - 1, 1 - width];
  for (let j = 0; j < points.length; j += 4) {
    if (normals[j]! > 35) continue;
    const i =
      Math.round((points[j]! - left) / step) + Math.round((points[j + 1]! - bottom) / step) * width;
    let occlusion = 0;
    for (const offset of directions) {
      const neighbour = i + offset * 2;
      const w = weights[neighbour]!;
      if (w > 0.14)
        occlusion += Math.max(
          0,
          Math.min(1, (heights[neighbour]! / w - points[j + 2]! - 0.15) / (step * 3)),
        );
    }
    normals[j + 2] = Math.round((127 * occlusion) / directions.length);
  }
  const at = (i: number): Sample => ({
    x: left + (i % width) * step,
    y: bottom + Math.floor(i / width) * step,
    z: heights[i]! / Math.max(0.00001, weights[i]!),
    weight: weights[i]!,
  });
  const iso = 0.11;
  const cross = (a: Sample, b: Sample) => {
    const t = (iso - a.weight) / (b.weight - a.weight);
    const x = a.x + (b.x - a.x) * t,
      y = a.y + (b.y - a.y) * t;
    const z = a.z + (b.z - a.z) * t;
    // A whole mountain face would hide the neighbouring passages in a steep cut.
    return { x, y, z, top: Math.min(z + 8, Math.max(z, surface(x, y) - mesh.elevation)) };
  };
  function segment(i: number, j: number, k: number) {
    const a = weights[i]! >= iso,
      b = weights[j]! >= iso,
      c = weights[k]! >= iso;
    if (a === b && b === c) return;
    const u = at(a === b ? k : b === c ? i : j),
      v = at(a === b ? i : b === c ? j : k),
      r = at(a === b ? j : b === c ? k : i);
    const p = cross(u, v),
      q = cross(u, r);
    if (p.top - p.z < 0.12 && q.top - q.z < 0.12) return;
    const base = rim.length / 4;
    for (const t of u.weight >= iso ? [p, q] : [q, p]) {
      rim.push(t.x, t.y, t.z - 0.65, 0, t.x, t.y, t.top, 1);
    }
    corners.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  for (let y = 1; y < height - 2; y++)
    for (let x = 1; x < width - 2; x++) {
      const i = y * width + x;
      segment(i, i + 1, i + width);
      segment(i + 1, i + width + 1, i + width);
    }
  if (!corners.length) return undefined;
  const limits = new Int8Array(rim.length);
  for (let i = 3; i < limits.length; i += 4) limits[i] = 127;
  return { points: Float32Array.from(rim), indices: Uint32Array.from(corners), normals: limits };
}
