import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

// Visit the triangles of the exported meshes in world metres. Plants are left out.
export function triangles(folder, visit) {
  const { headers, packed } = JSON.parse(readFileSync(folder + "buildings.json", "utf8"));
  const inventory = JSON.parse(readFileSync(folder + "inventory.json", "utf8"));
  const data = gunzipSync(Buffer.from(packed, "base64"));
  let at = 0;
  for (const [k, [, instances, vertices, corners]] of headers.entries()) {
    const { name, instances: placed } = inventory[k];
    const transforms = at,
      points = at + instances * 48,
      indices = points + vertices * 12;
    at = indices + corners * 2;
    if (placed[0][0] === "foliage") continue;
    const local = new Float64Array(vertices * 3);
    for (let c = 0; c < 3; c++)
      for (let i = 0, v = 0; i < vertices; i++) {
        v = ((v + data.readInt16LE(points + 2 * (c * vertices + i))) << 16) >> 16;
        local[3 * i + c] = v / 100;
      }
    const order = new Uint16Array(corners);
    for (let i = 0, v = 0; i < corners; i++)
      order[i] = v = (v + data.readUInt16LE(indices + 2 * i)) & 65535;
    for (let n = 0; n < instances; n++) {
      const m = Array.from(
        { length: 12 },
        (_, i) => data.readInt32LE(transforms + 48 * n + 4 * i) / (i < 9 ? 10000 : 100),
      );
      const world = Array.from({ length: vertices }, (_, i) => {
        const [x, y, z] = local.subarray(3 * i, 3 * i + 3);
        return [0, 1, 2].map((c) => x * m[c] + y * m[c + 3] + z * m[c + 6] + m[c + 9]);
      });
      for (let i = 0; i < corners; i += 3)
        visit(name, world[order[i]], world[order[i + 1]], world[order[i + 2]]);
    }
  }
  if (at !== data.length) throw Error("Unparsed structures");
}

// Visit the points of a square grid under a triangle, with the height of the triangle there.
export function scan([a, b, c], step, visit) {
  const range = (k) => [
    Math.ceil(Math.min(a[k], b[k], c[k]) / step),
    Math.floor(Math.max(a[k], b[k], c[k]) / step),
  ];
  const [dx, dy, ex, ey] = [b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1]];
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-6) return;
  const [left, right] = range(0),
    [bottom, top] = range(1);
  for (let j = bottom; j <= top; j++)
    for (let i = left; i <= right; i++) {
      const x = i * step - a[0],
        y = j * step - a[1];
      const u = (x * ey - y * ex) / det,
        v = (y * dx - x * dy) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      visit(i, j, a[2] + u * (b[2] - a[2]) + v * (c[2] - a[2]));
    }
}
