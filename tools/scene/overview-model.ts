import { meshLevels } from "../../src/scene/detail.ts";
import { decodeLibrary } from "../../src/scene/library.ts";
import type { ModelSource } from "./source.ts";

// Choose an existing distance level, accounting for the largest instance of a shared mesh.
export function overviewModel(source: ModelSource, waterSlot?: number): ModelSource {
  const { tier, placements, vertices: stored, indices: deltas } = source;
  if (tier === 1 || tier === 2 || deltas.length < 180) return source;
  const index = Uint32Array.of(tier, stored.length / 6, deltas.length);
  const { vertices, indices } = decodeLibrary({ index, stored, deltas, count: 1 })[0]!;
  if (waterSlot !== undefined)
    for (let i = 0; i < vertices.length; i += 6) if (vertices[i + 5] === waterSlot) return source;
  let scale = 1;
  for (let at = 0; at < placements.length; at += 12)
    for (let i = at; i < at + 9; i += 3)
      scale = Math.max(
        scale,
        Math.hypot(placements[i]!, placements[i + 1]!, placements[i + 2]!) / 10000,
      );
  const mesh = meshLevels(vertices, indices, 0, true);
  const level = mesh.levels.findLast(({ step }) => step * scale <= 115);
  if (!level?.step || !level.count) return source;
  const start = level.offset / 2;
  const order = mesh.indices.subarray(start, start + level.count);
  // Preserve seams and materials by remapping only the vertices actually used by this level.
  const used = new Uint8Array(stored.length / 6);
  for (const v of order) used[v] = 1;
  const remap = new Uint16Array(used.length);
  let count = 0;
  for (let i = 0; i < used.length; i++) if (used[i]) remap[i] = count++;
  const packed = new Int16Array(6 * count);
  const last = new Int16Array(6);
  for (let i = 0; i < used.length; i++) {
    if (!used[i]) continue;
    for (let p = 0; p < 6; p++) {
      const value = vertices[i * 6 + p]!;
      packed[p * count + remap[i]!] = p === 5 ? value : value - last[p]!;
      last[p] = value;
    }
  }
  const corners = new Uint16Array(order.length);
  let previous = 0;
  for (let i = 0; i < order.length; i++) {
    const next = remap[order[i]!]!;
    corners[i] = next - previous;
    previous = next;
  }
  return { tier, placements, vertices: packed, indices: corners };
}
