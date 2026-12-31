// Marks the terrain cells beside a river for the finer height grid. On the coarse one the banks
// cut through the narrow streams.
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

export function markRivers(mask, { folder, x, y, size }, elevations) {
  const json = (name) => JSON.parse(readFileSync(folder + name + ".json", "utf8"));
  const inventory = json("inventory");
  const { headers, packed } = json("buildings");
  const bytes = gunzipSync(Buffer.from(packed, "base64"));
  const cell = size / 512;
  const bed = new Map();
  let at = 0;
  for (const [index, [, count, points, corners]] of headers.entries()) {
    const placed = at,
      vertices = at + 48 * count,
      order = vertices + 12 * points;
    at = order + 2 * corners;
    if (!inventory[index].name.startsWith("bob_river")) continue;
    const local = [[], [], []];
    for (let k = 0; k < 3; k++) {
      let last = 0;
      for (let i = 0; i < points; i++) {
        last = ((last + bytes.readInt16LE(vertices + 2 * (k * points + i))) << 16) >> 16;
        local[k].push(last / 100);
      }
    }
    const ids = [];
    for (let i = 0, last = 0; i < corners; i++)
      ids.push((last = (last + bytes.readUInt16LE(order + 2 * i)) & 65535));
    for (let n = 0; n < count; n++) {
      const m = Array.from(
        { length: 12 },
        (_, k) => bytes.readInt32LE(placed + 48 * n + 4 * k) / (k < 9 ? 1e4 : 100),
      );
      const flat = local[0].map((_, i) =>
        [0, 1, 2].map(
          (k) => m[9 + k] + [0, 1, 2].reduce((sum, a) => sum + local[a][i] * m[3 * a + k], 0),
        ),
      );
      for (let i = 0; i < corners; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => flat[ids[i + k]]);
        const reach = Math.max(
          Math.hypot(b[0] - a[0], b[1] - a[1]),
          Math.hypot(c[0] - a[0], c[1] - a[1]),
        );
        const steps = Math.max(1, Math.ceil((6 * reach) / cell));
        for (let s = 0; s <= steps; s++)
          for (let t = 0; s + t <= steps; t++) {
            const [u, v, z] = [0, 1, 2].map(
              (k) => a[k] + ((b[k] - a[k]) * s + (c[k] - a[k]) * t) / steps,
            );
            const column = Math.floor((u - x) / cell),
              row = Math.floor((v - y) / cell);
            if (column < 0 || row < 0 || column >= 512 || row >= 512) continue;
            mask[row * 512 + column] = 1;
            // A shallow bend can disappear between height samples. Keep a little room for the
            // bed at nearby points, without cutting through high banks or bridge approaches.
            const gx = (4 * (u - x)) / cell,
              gy = (4 * (v - y)) / cell;
            const i = Math.round(gx),
              j = Math.round(gy);
            const p = i + j * 2049;
            const rise = elevations[p] - z;
            if (rise < -0.4 || rise > 0.65) continue;
            const weight = Math.max(0, 1 - 2.8 * ((gx - i) ** 2 + (gy - j) ** 2));
            const carve = Math.min(0.72, 0.4 + rise) * weight * Math.min(1, (0.65 - rise) * 3);
            if (carve > 0) bed.set(p, Math.max(bed.get(p) ?? 0, carve));
          }
      }
    }
  }
  for (const [p, carve] of bed) elevations[p] -= carve;
}
