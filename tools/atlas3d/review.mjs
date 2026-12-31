import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import sharp from "sharp";
const id = process.argv[2];
if (!id || !/^[-a-z0-9]+$/.test(id)) throw Error("Expected a region ID");
const dir = resolve(process.argv[3] ?? "reference/atlas3d", id);
const read = (name) => JSON.parse(readFileSync(resolve(dir, name + ".json")));
const { headers, packed, images, extras } = read("buildings");
const inventory = read("inventory");
const bytes = gunzipSync(Buffer.from(packed, "base64"));
const textures = new Map();
async function add(key, src) {
  textures.set(key, await sharp(src).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
}
await add(0, readFileSync(resolve(dir, "roof.webp")));
for (const [i, data] of images.entries()) await add(i + 4096, Buffer.from(data, "base64"));
for (const [i, data] of extras.entries()) await add(i + 8192, Buffer.from(data, "base64"));

let offset = 0;
function decode([, count, n, m]) {
  offset += count * 48;
  const data = new Int16Array(bytes.buffer, bytes.byteOffset + offset, n * 6);
  offset += n * 12;
  const points = Array.from({ length: n }, () => []);
  for (let k = 0; k < 6; k++) {
    let last = 0;
    for (let i = 0; i < n; i++) {
      last = k === 5 ? data[i + k * n] : ((last + data[i + k * n]) << 16) >> 16;
      points[i].push(k === 3 || k === 4 ? last / 1024 : last);
    }
  }
  const ix = new Uint16Array(bytes.buffer, bytes.byteOffset + offset, m);
  offset += m * 2;
  for (let i = 1; i < m; i++) ix[i] += ix[i - 1];
  return { points, ix };
}
const size = 144;
// Orthographic contact sheets show every exported surface without nearby scenery or pins.
function project({ points, ix }, yaw, tilt, output, left, top, width) {
  const sa = Math.sin(yaw),
    ca = Math.cos(yaw),
    se = Math.sin(tilt),
    ce = Math.cos(tilt);
  let xmin = Infinity,
    ymin = Infinity,
    xmax = -Infinity,
    ymax = -Infinity;
  const vertices = points.map(([x, y, z, u, v, slot]) => {
    const a = x * ca - y * sa,
      b = (x * sa + y * ca) * se + z * ce;
    xmin = Math.min(xmin, a);
    xmax = Math.max(xmax, a);
    ymin = Math.min(ymin, b);
    ymax = Math.max(ymax, b);
    return [a, b, (x * sa + y * ca) * ce - z * se, u, v, slot];
  });
  const scale = (size - 12) / Math.max(xmax - xmin, ymax - ymin);
  if (!Number.isFinite(scale)) throw Error("Degenerate geometry");
  for (const v of vertices) {
    v[0] = size / 2 + (v[0] - (xmax + xmin) / 2) * scale;
    v[1] = size / 2 - (v[1] - (ymax + ymin) / 2) * scale;
    v[2] *= scale;
  }
  const depth = new Float32Array(size * size).fill(Infinity);
  for (let i = 0; i < ix.length; i += 3) {
    const a = vertices[ix[i]],
      b = vertices[ix[i + 1]],
      c = vertices[ix[i + 2]];
    if (a[5] !== b[5] || b[5] !== c[5]) throw Error("Mixed materials in one triangle");
    const dx = b[0] - a[0],
      dy = b[1] - a[1],
      dz = b[2] - a[2],
      ex = c[0] - a[0],
      ey = c[1] - a[1],
      ez = c[2] - a[2];
    const det = dx * ey - dy * ex;
    if (Math.abs(det) < 1e-8) continue;
    const nx = dy * ez - dz * ey,
      ny = dz * ex - dx * ez;
    const light =
      0.76 +
      0.58 *
        Math.max(
          0,
          ((0.42 * nx + 0.58 * ny + 0.69 * det) * Math.sign(det)) / Math.hypot(nx, ny, det),
        );
    const { info, data } = textures.get(a[5] & 16383);
    const x0 = Math.ceil(Math.min(a[0], b[0], c[0])),
      x1 = Math.floor(Math.max(a[0], b[0], c[0]));
    const y0 = Math.ceil(Math.min(a[1], b[1], c[1])),
      y1 = Math.floor(Math.max(a[1], b[1], c[1]));
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const r = ((x - a[0]) * ey - (y - a[1]) * ex) / det;
        const s = ((y - a[1]) * dx - (x - a[0]) * dy) / det;
        if (r < 0 || s < 0 || r + s > 1) continue;
        const pos = y * size + x,
          z = a[2] + r * dz + s * ez;
        if (z >= depth[pos]) continue;
        const u = a[3] * (1 - r - s) + b[3] * r + c[3] * s,
          v = a[4] * (1 - r - s) + b[4] * r + c[4] * s;
        const t =
          4 *
          (Math.floor((u - Math.floor(u)) * info.width) +
            Math.floor((v - Math.floor(v)) * info.height) * info.width);
        if (a[5] >= 16384 && data[t + 3] < 110) continue;
        const out = ((y + top) * width + x + left) * 3;
        for (let k = 0; k < 3; k++) output[out + k] = Math.min(255, data[t + k] * light);
        depth[pos] = z;
      }
  }
}
const pages = [];
for (let start = 0; start < headers.length; start += 50) {
  const group = headers.slice(start, start + 50);
  const width = size * 10,
    height = Math.ceil(group.length / 5) * size;
  const out = Buffer.alloc(width * height * 3, Buffer.from([55, 66, 64]));
  const labels = [];
  for (const [i, header] of group.entries()) {
    const x = (i % 5) * size * 2,
      y = Math.floor(i / 5) * size,
      mesh = decode(header);
    project(mesh, -0.56, 0.53, out, x, y, width);
    project(mesh, 2.17, 0.96, out, x + size, y, width);
    labels.push('<text x="' + (x + 4) + '" y="' + (y + 16) + '">' + (start + i) + "</text>");
  }
  const name = "sheet-" + start + ".webp";
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" width="' +
    width +
    '" height="' +
    height +
    '"><g fill="#ffe3ae" font-size="14" font-family="monospace">' +
    labels.join("") +
    "</g></svg>";
  await sharp(out, { raw: { width, height, channels: 3 } })
    .composite([{ input: Buffer.from(svg) }])
    .webp({ quality: 86 })
    .toFile(resolve(dir, name));
  const list = inventory
    .slice(start, start + group.length)
    .map(
      (s) =>
        "<li>" +
        s.name.replaceAll("&", "&amp;").replaceAll("<", "&lt;") +
        " · " +
        s.instances.length +
        "</li>",
    )
    .join("");
  pages.push(
    "<section><h2>" +
      start +
      " – " +
      (start + group.length - 1) +
      '</h2><img src="' +
      name +
      '" loading="lazy" alt="Mesh views ' +
      start +
      ' onward"><ol start="' +
      start +
      '">' +
      list +
      "</ol></section>",
  );
}
if (offset !== bytes.length || inventory.length !== headers.length)
  throw Error("Incomplete review");
writeFileSync(
  resolve(dir, "Model-review.html"),
  '<!doctype html><html lang="en"><meta charset="utf-8"><title>' +
    id +
    " model review</title><style>body{background:#151b19;color:#efead9;font:15px system-ui;margin:2rem auto;max-width:1440px}img{display:block;width:100%}h2,li::marker{color:#f4d49c}ol{columns:19rem;line-height:1.6;overflow-wrap:anywhere}li{break-inside:avoid}</style><h1>" +
    id +
    " · " +
    headers.length +
    " models</h1><p>Two angles of each exported model in isolation. Numbers in the index show placement counts. Lighting is approximate.</p>" +
    pages.join("") +
    "</html>",
);
console.log("Rendered", headers.length, "models from two angles");
