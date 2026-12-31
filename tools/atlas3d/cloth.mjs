import { openSync, readSync, closeSync } from "node:fs";
import { inflateSync } from "node:zlib";
export function openCloth(game) {
  const fd = openSync(game + "/content/content0/collision.cache", "r");
  function get(pos, n) {
    const b = Buffer.alloc(n);
    if (readSync(fd, b, 0, n, pos) !== n) throw Error("short cloth read");
    return b;
  }
  const head = get(0, 64);
  if (head.toString("ascii", 0, 4) !== "CC3W") throw Error("unexpected collision cache");
  const names = get(head.readUInt32LE(28), head.readUInt32LE(36)),
    records = get(head.readUInt32LE(16), head.readUInt32LE(24) * 64);
  const byPath = new Map();
  for (let off = 0; off < records.length; off += 64) {
    const k = records.readUInt32LE(off);
    const key = names.toString("utf8", k, names.indexOf(0, k)).replaceAll("\\", "/");
    if (key.endsWith(".redcloth")) byPath.set(key, off);
  }
  function read(path) {
    const off = byPath.get(path);
    if (off === undefined) return [];
    const b = inflateSync(get(records.readUInt32LE(off + 12), records.readUInt32LE(off + 20)));
    const base = b.indexOf(Buffer.from([90, 91, 92, 93]));
    if (base < 0) return [];
    const u = (i) => b.readUInt32LE(i),
      ptr = (i) => u(i) + base;
    const tag = b.indexOf("SubmeshParameters") - base;
    const uvtag = b.indexOf("BufferF32x2") - base;
    const parts = [];
    for (let i = base; i + 156 < b.length; i += 4) {
      if (u(i) !== 48 || u(i + 8) !== tag || u(i + 104) !== tag) continue;
      const object = ptr(i + 120),
        indices = ptr(i + 128),
        length = u(i + 144);
      const n = u(object + 120),
        channels = ptr(object + 136),
        count = u(object + 152);
      const pos = ptr(ptr(channels) + 120);
      let uv = 0;
      for (let j = 0; j < count; j++) {
        const ch = ptr(channels + j * 8);
        if (u(ch + 8) === uvtag) {
          uv = ptr(ch + 120);
          break;
        }
      }
      if (
        !n ||
        length % 3 ||
        !uv ||
        indices + length * 4 > b.length ||
        pos + 12 * n > b.length ||
        uv + 8 * n > b.length
      )
        continue;
      const points = Array.from({ length: n }, (_, j) => [
        ...[0, 4, 8].map((k) => Math.round(b.readFloatLE(pos + 12 * j + k) * 100)),
        ...[0, 4].map((k) => Math.round(b.readFloatLE(uv + 8 * j + k) * 1024)),
      ]);
      // Centre repeating UVs on a whole tile. A few cloth seams carry a non-texture sentinel.
      for (const axis of [3, 4]) {
        const valid = points.map((p) => p[axis]).filter((v) => Math.abs(v) < 65536);
        if (!valid.length) throw Error("Invalid UVs in " + path);
        const shift = 1024 * Math.round((Math.max(...valid) + Math.min(...valid)) / 2048);
        for (const p of points) p[axis] = Math.abs(p[axis]) >= 65536 ? 0 : p[axis] - shift;
      }
      const ix = Array.from({ length }, (_, j) => u(indices + j * 4));
      if (
        ix.some((i) => i >= n) ||
        points.some((p) => p.some((x) => !Number.isFinite(x) || Math.abs(x) > 32767))
      )
        throw Error(path + " invalid cloth geometry");
      parts.push({ points, ix });
    }
    return parts;
  }
  return { read, close: () => closeSync(fd) };
}
