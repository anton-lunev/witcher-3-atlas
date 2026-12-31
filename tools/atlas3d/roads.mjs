import sharp from "sharp";
import { writeFileSync } from "node:fs";
const side = 4096;
function triangle(buffer, a, b, c) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    ex = c[0] - a[0],
    ey = c[1] - a[1];
  const det = dx * ey - dy * ex;
  if (Math.abs(det) < 1e-6) return;
  const left = Math.max(0, Math.ceil(Math.min(a[0], b[0], c[0]))),
    right = Math.min(side - 1, Math.floor(Math.max(a[0], b[0], c[0])));
  const top = Math.max(0, Math.ceil(Math.min(a[1], b[1], c[1]))),
    bottom = Math.min(side - 1, Math.floor(Math.max(a[1], b[1], c[1])));
  for (let y = top; y <= bottom; y++)
    for (let x = left; x <= right; x++) {
      const u = ((x - a[0]) * ey - (y - a[1]) * ex) / det;
      const v = ((y - a[1]) * dx - (x - a[0]) * dy) / det;
      if (u < 0 || v < 0 || u + v > 1) continue;
      const p = x + y * side;
      buffer[p] = Math.max(buffer[p], (1 - u - v) * a[2] + u * b[2] + v * c[2]);
    }
}
export function roadLayer(world) {
  const coverage = Buffer.alloc(side * side);
  let strips = 0,
    unsupported = 0;
  function add(p, m) {
    const path = p.diffuseTexture?.import ?? "";
    if (
      !/\/(?:footpath|road_tracks|mud_tracks|dirt_road|cobblestone_road|paved_road|stone_road|gravel_road)/.test(
        path,
      )
    )
      return;
    const n = p.cookedVertexCount,
      k = p.cookedIndexCount;
    if (
      !n ||
      !k ||
      k % 3 ||
      p.cookedVertices?.length !== 64 * n ||
      p.cookedIndices?.length !== 2 * k
    ) {
      unsupported++;
      return;
    }
    const vertices = Buffer.from(p.cookedVertices),
      indices = Buffer.from(p.cookedIndices);
    const box = p.cookedBoundingBox ?? p.boundingBox;
    const points = [];
    for (let i = 0; i < n; i++) {
      const j = 64 * i;
      const x = vertices.readFloatLE(j),
        y = vertices.readFloatLE(j + 4),
        z = vertices.readFloatLE(j + 8);
      const east = x * m[0] + y * m[3] + z * m[6] + m[9],
        north = x * m[1] + y * m[4] + z * m[7] + m[10];
      if (
        !Number.isFinite(east + north) ||
        (box &&
          (east < box.Min.X - 1 ||
            east > box.Max.X + 1 ||
            north < box.Min.Y - 1 ||
            north > box.Max.Y + 1))
      ) {
        unsupported++;
        return;
      }
      points.push([
        ((east - world.x) * side) / world.size - 0.5,
        (1 - (north - world.y) / world.size) * side - 0.5,
        vertices[j + 15],
      ]);
    }
    for (let i = 0; i < indices.length; i += 6) {
      const a = points[indices.readUInt16LE(i)],
        b = points[indices.readUInt16LE(i + 2)],
        c = points[indices.readUInt16LE(i + 4)];
      if (!a || !b || !c) throw Error("Road index out of range");
      triangle(coverage, a, b, c);
    }
    strips++;
  }
  async function save() {
    const data = await sharp(coverage, { raw: { width: side, height: side, channels: 1 } })
      .resize(2048)
      .blur(0.5)
      .greyscale()
      .raw()
      .toBuffer();
    writeFileSync(
      world.folder + "road-mask.bin",
      Uint8Array.from(data, (x) => Math.round(x / 51)),
    );
    return { strips, unsupported };
  }
  return { add, save };
}
