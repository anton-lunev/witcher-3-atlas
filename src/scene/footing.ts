import type { LoadedPart } from "./assets.ts";
import { CUTOUT, SHEET_STRIDE } from "./library.ts";
import type { PatchMesh } from "./terrain.ts";

// A ring around the centre bridges seams between boards without treating a post as a floor.
const STEP = 0.28;
const offsets = [0, 0];
for (let i = 0; i < 8; i++) {
  const angle = (i * Math.PI) / 4;
  offsets.push(STEP * Math.cos(angle), STEP * Math.sin(angle));
}

function probe(x: number, y: number, lower: number, upper: number) {
  const hits: number[][] = Array.from({ length: offsets.length / 2 }, () => []);
  function triangle(points: Float32Array, a: number, b: number, c: number) {
    const ax = points[a]!,
      ay = points[a + 1]!,
      az = points[a + 2]!;
    const bx = points[b]!,
      by = points[b + 1]!,
      bz = points[b + 2]!;
    const cx = points[c]!,
      cy = points[c + 1]!,
      cz = points[c + 2]!;
    if (
      x < Math.min(ax, bx, cx) - STEP ||
      x > Math.max(ax, bx, cx) + STEP ||
      y < Math.min(ay, by, cy) - STEP ||
      y > Math.max(ay, by, cy) + STEP ||
      Math.min(az, bz, cz) > upper ||
      Math.max(az, bz, cz) < lower
    )
      return;
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const nx = (bz - az) * (cy - ay) - (cz - az) * (by - ay);
    const ny = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(area) < 1e-6 || nx * nx + ny * ny > area * area) return;
    for (let i = 0; i < offsets.length; i += 2) {
      const dx = x - ax + offsets[i]!,
        dy = y - ay + offsets[i + 1]!;
      const u = (dx * (cy - ay) - dy * (cx - ax)) / area;
      const v = ((bx - ax) * dy - (by - ay) * dx) / area;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const z = az + u * (bz - az) + v * (cz - az);
      if (z >= lower && z <= upper) hits[i / 2]!.push(z);
    }
  }
  function support(target: number, min = lower, max = upper) {
    let best: number | undefined;
    let centre: number | undefined;
    for (const [i, ray] of hits.entries()) {
      for (const z of ray) {
        if (z < min || z > max) continue;
        if (centre !== undefined && Math.abs(z - centre) <= STEP) continue;
        if (best !== undefined && Math.abs(z - target) >= Math.abs(best - target)) continue;
        let count = 0;
        for (const other of hits) if (other.some((value) => Math.abs(z - value) <= STEP)) count++;
        if (count >= (i === 0 ? 2 : 6)) best = z;
      }
      if (i === 0) centre = best;
    }
    return best;
  }
  return { triangle, support };
}

export function outdoorFooting(
  x: number,
  y: number,
  base: number,
  height: number,
  parts: Iterable<Pick<LoadedPart, "placed">>,
  authored?: number,
) {
  // Encounter volumes often start below ground. Trust elevated spawns only on a matching deck.
  const top = base + Math.min(2.6, height);
  const hint =
    authored !== undefined && authored > top && Number.isFinite(authored) ? authored : undefined;
  const ceiling = hint === undefined ? top + STEP : hint + 0.8;
  const test = probe(x, y, base, ceiling);
  for (const part of parts)
    for (const { model, matrices: m } of part.placed) {
      const { vertices, indices, radius, tier } = model;
      if (tier === 3) continue;
      const reach = radius + STEP;
      for (let i = 0; i < m.length; i += 12) {
        const px = m[i + 9]!,
          py = m[i + 10]!,
          pz = m[i + 11]!;
        if (
          Math.abs(px - x) > reach ||
          Math.abs(py - y) > reach ||
          pz + reach < base ||
          pz - reach > ceiling
        )
          continue;
        const points = new Float32Array(vertices.length / 2);
        for (let k = 0; k < vertices.length; k += 6) {
          const u = vertices[k]! * 0.01,
            v = vertices[k + 1]! * 0.01,
            w = vertices[k + 2]! * 0.01;
          points[k / 2] = px + u * m[i]! + v * m[i + 3]! + w * m[i + 6]!;
          points[k / 2 + 1] = py + u * m[i + 1]! + v * m[i + 4]! + w * m[i + 7]!;
          points[k / 2 + 2] = pz + u * m[i + 2]! + v * m[i + 5]! + w * m[i + 8]!;
        }
        for (let k = 0; k < indices.length; k += 3) {
          const a = indices[k]!,
            material = vertices[a * 6 + 5]!;
          if (material < SHEET_STRIDE || material >= CUTOUT) continue;
          test.triangle(points, 3 * a, 3 * indices[k + 1]!, 3 * indices[k + 2]!);
        }
      }
    }
  if (hint !== undefined && test.support(hint, hint - 0.55, hint + 0.3) !== undefined)
    return test.support(ceiling, hint - 0.55)!;
  const contact = test.support(top, base, top);
  if (contact === undefined) return base;
  // A solid deck can have its underside below the head and the planks just above.
  return test.support(top + STEP, contact, top + STEP) ?? contact;
}

export function indoorFooting(
  x: number,
  y: number,
  z: number,
  mesh: PatchMesh & { readonly elevation?: number },
) {
  if (mesh.elevation === undefined) return z;
  const { points, indices, elevation } = mesh;
  const target = z - elevation;
  const test = probe(x, y, target - 2.5, target + 1);
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 4;
    test.triangle(points, a, indices[i + 1]! * 4, indices[i + 2]! * 4);
  }
  return (test.support(target - 0.1) ?? target) + elevation;
}
