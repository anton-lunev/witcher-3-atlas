export function* foliage(g, readResource, dir) {
  for (const { entry } of g.list(".flyr")) {
    if (!entry.path.startsWith(dir)) continue;
    const { imports, chunks } = readResource(g, entry.path);
    const b = Buffer.from(chunks[0].tail);
    let at = 0;
    const count = () => {
      let byte = b[at++],
        n = byte & 63,
        more = byte & 64,
        k = 64;
      while (more) {
        byte = b[at++];
        n += k * (byte & 127);
        k *= 128;
        more = byte & 128;
      }
      return n;
    };
    for (let section = 0; section < 2; section++)
      for (let groups = count(); groups > 0; groups--) {
        const asset = imports[-b.readInt32LE(at) - 1].path;
        at += 4;
        for (let n = count(); n > 0; n--, at += 24)
          yield [asset, ...[0, 4, 8, 12, 16, 20].map((k) => b.readFloatLE(at + k))];
      }
  }
}

export function plantGroups(g, readResource, { dir, x: x0, y: y0, size }, include) {
  const groups = {};
  for (const [path, x, y, z, s, a, b] of foliage(g, readResource, dir)) {
    if (x < x0 || y < y0 || x >= x0 + size || y >= y0 + size || !include(path, x, y, s)) continue;
    if (!Number.isFinite(x + y + z + s + a + b) || s <= 0)
      throw Error("Invalid plant transform in " + path);
    const name = path.split("/").at(-1).slice(0, -4);
    // The heading is a rotation about the vertical, stored as the sine and cosine of its half.
    const sin = 2 * a * b,
      cos = b * b - a * a;
    const m = [cos * s, sin * s, 0, -sin * s, cos * s, 0, 0, 0, s, x, y, z];
    (groups[path] ??= []).push({ name, path, file: "foliage", m });
  }
  return groups;
}

function submeshes(b) {
  let at = 1800;
  while (at < 4200 && !(b.readInt32LE(at - 8) < 0 && [40, 44, 48, 56].includes(b.readInt32LE(at))))
    at += 4;
  if (at === 4200) throw Error("Unsupported plant layout");
  const strides = [];
  while ([40, 44, 48, 56].includes(b.readInt32LE(at + 720 * strides.length)))
    strides.push(b.readInt32LE(at + 720 * strides.length));
  const base = at + 720 * (strides.length + 1) + 20,
    levels = b.readInt32LE(base),
    start = base + 4 + levels * 24;
  let p = start + strides.length * 20,
    k = 0;
  const out = [];
  for (let level = 0; level < levels; level++) {
    out.push([]);
    for (let n = b.readInt32LE(base + 4 + level * 24); n > 0; n--, k++) {
      const verts = b.readInt32LE(start + k * 40 + 12),
        indices = b.readInt32LE(start + k * 40 + 24);
      const data = b.subarray(p, (p += verts * strides[k]));
      const ix = b.subarray(p, p + indices * 2);
      p += indices * 2 + (indices % 2) * 2;
      out[level].push({ step: strides[k], verts, indices, data, ix });
    }
  }
  if (p !== b.length) throw Error("Unparsed SpeedTree data");
  return out;
}

export function readPlant(g, path, instances, find) {
  const raw = Buffer.from(g.read(path));
  const offset = raw.indexOf("SRT 07");
  if (offset < 0) throw Error("Missing SpeedTree header in " + path);
  const b = raw.subarray(offset);
  const vine = path.includes("/vineyard/");
  const rock = path.includes("/rocks/");
  const grass = path.includes("/grass_common/");
  const dry = path.includes("/trees/dry_forest/");
  const marsh = path.includes("/grass_marsh/");
  const sunflower = path.includes("/sunflower_cluster");
  const image = (name) => find("/" + name + ".dds");
  const levels = submeshes(b);
  const points = [],
    indices = [];
  for (const { step, verts, indices: n, data, ix } of levels[vine ? 0 : levels.length - 1]) {
    const surface = dry
      ? image(step === 48 ? "dry_bark" : "dry_branches")
      : marsh
        ? image(step === 48 ? "marsh_dry_stem" : "grass_marsh")
        : vine
          ? image("vineyard")
          : rock
            ? image("rocks")
            : grass
              ? "environment/vegetation/grass/grass_common/grass_common.dds"
              : image(sunflower && step === 48 ? "sunflower_stem" : "vegetables");
    const d = new DataView(data.buffer, data.byteOffset, data.length),
      from = points.length;
    for (let i = 0; i < verts; i++) {
      const at = (k) => d.getFloat16(i * step + 2 * k, true);
      points.push([
        ...[0, 1, 2].map((k) => Math.round(100 * at(k))),
        ...[4, 5].map((k) => Math.max(-32767, Math.min(32767, Math.round(1024 * at(k))))),
        surface,
        !rock && (step !== 48 || vine),
      ]);
    }
    for (let i = 0; i < n; i++) indices.push(from + ix.readUInt16LE(2 * i));
  }
  // Rows of vines should stay in sight from as far as a house does.
  return {
    name: instances[0].name,
    tier: vine
      ? 0
      : dry && /dry_tree_(?:bigest|big\.srt|med)/.test(path)
        ? 3
        : grass || rock || marsh || dry
          ? 2
          : 1,
    instances,
    points,
    indices,
    detail: vine ? 0 : levels.length - 1,
    levels: levels.length,
  };
}
