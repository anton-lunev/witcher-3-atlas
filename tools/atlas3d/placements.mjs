import { hiddenAtStart, hiddenLayerGroups } from "../extract/collectibles.ts";
import { parseResource, readResource } from "../extract/cr2w.ts";
import { fnv1a64 } from "../extract/textures.ts";

export function sector(c, byId, kind) {
  const b = Buffer.from(c.tail);
  let off = 5;
  function count() {
    let first = b[off++],
      v = first & 63,
      more = first & 64,
      k = 64;
    while (more) {
      const next = b[off++];
      v += k * (next & 127);
      k *= 128;
      more = next & 128;
    }
    return v;
  }
  const refs = Array.from({ length: count() }, () => {
    off += 32;
    return byId.get(b.readBigUInt64LE(off - 8));
  });
  const entries = Array.from({ length: count() }, () => {
    const k = off;
    off += 24;
    return { kind: b[k], idx: b.readUInt32LE(k + 4) };
  });
  const size = count();
  if (off + size !== b.length) throw Error("size " + size);
  return entries
    .filter((e) => e.kind === kind)
    .map((e) => {
      const i = off + e.idx;
      return {
        path: refs[b.readUInt16LE(i + 56)],
        matrix: Array.from({ length: 12 }, (_, j) => b.readFloatLE(i + j * 4)),
      };
    });
}

export function placements(g, world, report, config, roads) {
  const { dir, x, y, size } = world;
  const paths = (s) => g.list(s).map(({ entry }) => entry.path);
  const byId = new Map(
    paths(".w2mesh").map((p) => [fnv1a64(Buffer.from(p.replaceAll("/", "\\"))), p]),
  );
  const hidden = hiddenLayerGroups(g).filter((s) => s.startsWith(dir));
  const templates = new Map();
  function streamed(packed, p) {
    if (!packed?.length) return [];
    const b = Buffer.from(packed);
    // These earlier component streams share the chunk layout used by the current reader.
    if (b.readUInt32LE(4) >= 156 && b.readUInt32LE(4) < 164) b.writeUInt32LE(164, 4);
    try {
      return parseResource(b, p).chunks;
    } catch (e) {
      report.unreadableStreams.push({ path: p, error: e.message });
      return [];
    }
  }
  function loadTemplate(p) {
    if (!p || !p.endsWith(".w2ent") || !g.find(p) || p.includes("_inventory_entities")) return [];
    if (templates.has(p)) return templates.get(p);
    const r = readResource(g, p),
      parts = [];
    templates.set(p, parts);
    for (const inc of r.chunks[0].properties.includes ?? [])
      parts.push(...loadTemplate(inc?.import));
    for (const c of r.chunks) {
      if (c.properties.mesh?.import) parts.push(c);
      for (const sub of streamed(c.properties.streamingDataBuffer, p))
        if (sub.properties.mesh?.import) parts.push(sub);
    }
    return parts;
  }
  const all = [];
  for (const p of paths(".w2l")) {
    if (!p.startsWith(dir)) continue;
    if ((p.includes("/quests/") || hiddenAtStart(p, hidden)) && !config.interiorLayers?.has(p))
      continue;
    const layer = readResource(g, p);
    const file = p.slice(dir.length);
    for (const c of layer.chunks) {
      if (c.className === "CStripeComponent") {
        const owner = layer.chunks[c.parent]?.properties.transform;
        roads.add(c.properties, compose(transform(owner), transform(c.properties.transform)));
        continue;
      }
      const placed = streamed(c.properties.streamingDataBuffer, p);
      const inherited = loadTemplate(c.properties.template?.import);
      for (const part of [...placed, ...inherited]) {
        const tree = part.properties.baseTree?.import;
        const landmark =
          part.className === "CDynamicFoliageComponent" && config.landmarkTree?.(tree);
        const path = landmark
          ? tree
          : (part.properties.mesh?.import ?? part.properties.resource?.import);
        if (!landmark && !path?.match(/\.(w2mesh|redcloth)$/)) continue;
        const name = path.split("/").at(-1).split(".")[0];
        const m = compose(transform(c.properties.transform), transform(part.properties.transform));
        all.push({
          file,
          path,
          name,
          m,
          bounds: placed.includes(part) ? part.properties.boundingBox : undefined,
          source: c.className,
        });
      }
    }
    for (const c of layer.chunks.filter((c) => c.className === "CSectorData")) {
      for (const { path, matrix } of sector(c, byId, 1)) {
        if (!path) {
          report.unknownSectors++;
          continue;
        }
        all.push({
          file: p.slice(dir.length),
          path,
          name: path.split("/").at(-1).slice(0, -7),
          m: matrix,
        });
      }
    }
  }

  function transform(t = {}) {
    const {
      position: p = { x: 0, y: 0, z: 0 },
      rotation: r = { pitch: 0, roll: 0, yaw: 0 },
      scale: s = { x: 1, y: 1, z: 1 },
    } = t;
    const rad = Math.PI / 180;
    const a = r.yaw * rad,
      b = r.pitch * rad,
      c = r.roll * rad;
    const ca = Math.cos(a),
      sa = Math.sin(a),
      cb = Math.cos(b),
      sb = Math.sin(b),
      cc = Math.cos(c),
      sc = Math.sin(c);
    return compose(
      [ca, sa, 0, -sa, ca, 0, 0, 0, 1, p.x, p.y, p.z],
      compose(
        [1, 0, 0, 0, cb, sb, 0, -sb, cb, 0, 0, 0],
        [cc * s.x, 0, -sc * s.x, 0, s.y, 0, sc * s.z, 0, cc * s.z, 0, 0, 0],
      ),
    );
  }
  function compose(a, b) {
    return b.map((_, i) => {
      const k = i % 3,
        j = i - k;
      return a[k] * b[j] + a[k + 3] * b[j + 1] + a[k + 6] * b[j + 2] + (j === 9 ? a[k + 9] : 0);
    });
  }
  const unique = new Set();
  const objects = all.filter((item) => {
    const { name, path, m, file } = item;
    const chosen =
      config.placed?.(item) ?? (config.include?.(item) || config.keep?.(item) ? true : undefined);
    if (chosen === false) return false;
    if (
      chosen === undefined &&
      !/(?:^|\/)environment\/(architecture|terrain_surroundings|decorations|vegetation|buildings|landmarks)\//.test(
        path,
      )
    )
      return false;
    if (
      /blockout|^occluder|^collision|^invisible|^blockout_box$|^interior_window_distance_block$|proxy|_volume|volume_|_blocker|_collision|collider|_interior|puddle|^bcg_|wyzima_background|^cave_(?!ground_small_floor)|^shadow_mesh|^box_250|sketch_fence_.*rope|^blood|^corpse|^dead_|^grass_bush|^ivy_|^decal|^fog_|^plane_|^fx_|_ns_room|^rock_little_round/.test(
        name,
      ) &&
      chosen === undefined
    )
      return false;
    if (
      /(?:^|\/)(?:interiors?(_ns)?|ivy_blockout|invisible_collision|volume)\.w2l$/.test(file) &&
      !/wall|window|door|roof/.test(name) &&
      chosen === undefined
    )
      return false;
    if (m[9] < x || m[9] > x + size || m[10] < y || m[10] > y + size) return false;
    if (m.length !== 12 || !m.every(Number.isFinite)) throw Error("Invalid placement " + file);
    const key = path + " " + m.map((n) => Math.round(n * 100)).join();
    if (unique.has(key) || config.drop?.(item)) return false;
    unique.add(key);
    return true;
  });

  return Object.groupBy(objects, (o) => o.path);
}
