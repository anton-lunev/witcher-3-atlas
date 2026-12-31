import { readResource } from "../extract/cr2w.ts";
export function reader(g, cloth, patches, slicesOf, notes, config) {
  const surfaceOf = config.materials?.(g, readResource) ?? diffuse;
  const mats = new Map();
  const materialFiles = new Map();
  function materialFile(path) {
    if (!materialFiles.has(path)) materialFiles.set(path, readResource(g, path));
    return materialFiles.get(path);
  }
  function masked(r, ref, depth = 0) {
    if (!ref || depth > 5) return false;
    if (ref.import) {
      if (ref.import.endsWith(".w2mi") && g.find(ref.import))
        return masked(materialFile(ref.import), { chunk: 0 }, depth + 1);
      return (
        /\/pbr_hair\.w2mg$/.test(ref.import) ||
        (ref.import.endsWith(".w2mg") &&
          g.find(ref.import) &&
          materialFile(ref.import).chunks[0].properties.sortGroup === "RSG_Hair")
      );
    }
    const props = r.chunks[ref.chunk]?.properties;
    return props?.enableMask ?? masked(r, props?.baseMaterial, depth + 1);
  }
  function diffuse(r, ref, depth = 0) {
    if (depth > 5 || !ref) return;
    if (ref.import) {
      const path = ref.import;
      if (!path.endsWith(".w2mi") || !g.find(path)) return;
      if (!mats.has(path)) {
        const sub = materialFile(path);
        mats.set(
          path,
          diffuse(sub, { chunk: 0 }, depth + 1) ??
            sub.imports.find(
              (i) => i.path.endsWith(".xbm") && !/_(?:n|s|m|h|mask|normal)\.xbm/.test(i.path),
            )?.path,
        );
      }
      return mats.get(path);
    }
    const c = r.chunks[ref.chunk];
    if (!c) return;
    const b = Buffer.from(c.tail);
    let normal;
    for (let i = 4; i + 12 <= b.length;) {
      const size = b.readUInt32LE(i);
      if (size === 12 && r.names[b.readUInt16LE(i + 4)] === "Normal")
        normal = r.imports[-b.readInt32LE(i + 8) - 1]?.path;
      if (
        size === 12 &&
        /^(Diffuse|BaseColor|DiffuseTexture|DiffuseA|DiffuseArray|DiffuseMap|SnowDiffuse|web)$/i.test(
          r.names[b.readUInt16LE(i + 4)],
        )
      ) {
        const src = r.imports[-b.readInt32LE(i + 8) - 1]?.path;
        const flat = src?.match(
          /(?:^engine\/textures\/editor|\/decals\/colours)\/(black|grey)\.xbm$/,
        )?.[1];
        if (flat) return "@" + flat;
        if (src?.endsWith("/debug-delete.xbm")) {
          i += size;
          continue;
        }
        if (/\.(?:xbm|texarray)$/.test(src ?? "")) return src;
      }
      if (size < 8) break;
      i += size;
    }
    return (
      diffuse(r, c.properties.baseMaterial, depth + 1) ??
      (depth === 0 && normal?.endsWith("_n.xbm") ? normal.replace(/_n\.xbm$/, ".xbm") : undefined)
    );
  }

  // The snow shader lays a second texture, snow or moss, over the faces that point up.
  function cover(r, ref) {
    const found = { SnowDiffuse: undefined, ThresholdMin: undefined, ThresholdMax: undefined };
    for (let depth = 0; ref && depth < 6; depth++) {
      if (ref.import?.endsWith(".w2mg"))
        return ref.import.endsWith("/special/snow.w2mg")
          ? {
              surface: found.SnowDiffuse ?? "environment/textures_tileable/snow/snow_flat.xbm",
              from: found.ThresholdMin ?? 0.25,
              to: found.ThresholdMax ?? 0.85,
            }
          : undefined;
      if (ref.import) {
        if (!g.find(ref.import)) return;
        r = materialFile(ref.import);
        ref = { chunk: 0 };
      }
      const c = r.chunks[ref.chunk];
      const b = Buffer.from(c?.tail ?? []);
      for (let i = 4; i + 12 <= b.length;) {
        const size = b.readUInt32LE(i);
        const key = r.names[b.readUInt16LE(i + 4)];
        if (size === 12 && key in found)
          found[key] ??=
            key === "SnowDiffuse"
              ? r.imports[-b.readInt32LE(i + 8) - 1]?.path
              : b.readFloatLE(i + 8);
        if (size < 8) break;
        i += size;
      }
      ref = c?.properties.baseMaterial;
    }
  }

  function surfaceGrid(chunks, cd, buf, size) {
    const cell = Math.max(0.07, size / 65);
    const set = new Set();
    for (const { count, num, step, vo, io } of chunks) {
      const xyz = [];
      for (let j = 0; j < count; j++) {
        xyz.push(
          ["X", "Y", "Z"].map(
            (axis, k) =>
              (cd.quantizationScale[axis] * buf.readUInt16LE(vo + step * j + 2 * k)) / 65535 / cell,
          ),
        );
      }
      for (let j = 0; j < num; j += 3) {
        const a = xyz[buf.readUInt16LE(io + j * 2)],
          b = xyz[buf.readUInt16LE(io + j * 2 + 2)],
          c = xyz[buf.readUInt16LE(io + j * 2 + 4)];
        const u = b[0] - a[0],
          v = b[1] - a[1],
          w = b[2] - a[2];
        const x = c[0] - a[0],
          y = c[1] - a[1],
          z = c[2] - a[2];
        const steps = Math.max(
          1,
          Math.ceil(
            Math.max(Math.abs(u), Math.abs(v), Math.abs(w), Math.abs(x), Math.abs(y), Math.abs(z)) *
              1.5,
          ),
        );
        for (let s = 0; s <= steps; s++)
          for (let t = 0; t <= steps - s; t++) {
            const i = Math.round(a[0] + (u * s + x * t) / steps);
            const k = Math.round(a[1] + (v * s + y * t) / steps);
            const m = Math.round(a[2] + (w * s + z * t) / steps);
            set.add(i + 256 * k + 65536 * m);
          }
      }
    }
    return set;
  }
  const offsets = [];
  for (let x = -1; x <= 1; x++)
    for (let y = -1; y <= 1; y++)
      for (let z = -1; z <= 1; z++) offsets.push(x + 256 * y + 65536 * z);
  function loss(from, to) {
    let missing = 0;
    for (const v of from) if (!to.has(v) && !offsets.some((k) => to.has(v + k))) missing++;
    return missing / from.size;
  }
  function chooseLevel(options, cd, buf, size, important, structural) {
    if (options.length <= 1 || important) return 0;
    const masks = options[0].filter((c) => c.alpha);
    const original = surfaceGrid(options[0], cd, buf, size);
    let pick = 0;
    for (let j = 1; j < options.length; j++) {
      if (masks.some((m) => !options[j].some((c) => c.alpha && c.surface === m.surface))) break;
      const test = surfaceGrid(options[j], cd, buf, size);
      if (
        !test.size ||
        Math.max(loss(original, test), loss(test, original)) > (structural ? 0.003 : 0.027)
      )
        break;
      pick = j;
    }
    return pick;
  }

  return function read(path, instances) {
    const name = instances[0].name;
    const r = readResource(g, path),
      d = r.chunks[0].properties,
      cd = d.cookedData;
    if (path.endsWith(".redcloth")) {
      const parts = cloth.read(path);
      if (!parts.length) throw Error("No cloth geometry " + name);
      let material = 0;
      const points = [],
        indices = [];
      for (const part of parts.slice(0, d.materials.length)) {
        const cut = masked(r, d.materials[material]);
        const surface =
          diffuse(r, d.materials[material++]) ??
          r.imports.find((i) => i.path.endsWith(".xbm"))?.path;
        if (!surface) throw Error("Missing cloth texture " + name);
        const offset = points.length;
        for (const v of part.points) {
          v[4] = 1024 - v[4];
          points.push([
            ...v,
            surface,
            cut ||
              /flag|rag_wawing|fabric|fishing_net|hanging_herbs|cave_roots|moss_hanging|casual_burn|cartbrok|witch_tapestry/.test(
                surface,
              ),
          ]);
        }
        for (const i of part.ix) indices.push(offset + i);
      }
      return { name, tier: /tent|flag/.test(name) ? 0 : 2, instances, points, indices };
    }
    if (!cd?.renderChunks || !g.find(path + ".1.buffer")) return;
    const { Min: a, Max: b } = d.boundingBox;
    const size = Math.max(b.X - a.X, b.Y - a.Y, b.Z - a.Z);
    if (
      !config.keepSmallParts &&
      size < 0.65 &&
      !instances.some((item) => config.keepSmallPart?.(item)) &&
      !/board_adv|beehive|plank|support|beam|pillar|stair|shutter|window|post|wall|rope|bucket/.test(
        name,
      )
    )
      return;
    for (const { m, bounds } of instances) {
      if (!bounds) continue;
      // A few job and house entities store this box relative to themselves.
      const box = Math.hypot(bounds.Min.X + bounds.Max.X, bounds.Min.Y + bounds.Max.Y) / 2;
      if (box < 30 && Math.hypot(m[9], m[10]) > 100) continue;
      const center = [(a.X + b.X) / 2, (a.Y + b.Y) / 2, (a.Z + b.Z) / 2];
      const diff = ["X", "Y", "Z"].map(
        (axis, j) =>
          m[j + 9] +
          center[0] * m[j] +
          center[1] * m[j + 3] +
          center[2] * m[j + 6] -
          (bounds.Min[axis] + bounds.Max[axis]) / 2,
      );
      if (
        Math.hypot(...diff) >
        Math.max(
          0.2,
          0.1 * Math.hypot(...["X", "Y", "Z"].map((axis) => bounds.Max[axis] - bounds.Min[axis])),
        )
      )
        patches.push([name, ...diff.map((x) => +x.toFixed(2))]);
    }
    const chunks = Buffer.from(cd.renderChunks),
      buf = Buffer.from(g.read(path + ".1.buffer"));
    const view = new DataView(buf.buffer, buf.byteOffset, buf.length);
    const levels = {};
    let drawn = 0,
      bare = 0;
    // The chunk count takes a second byte from 64 chunks up.
    const head = chunks[0] & 64 ? 2 : 1;
    for (let i = head; i + 37 <= chunks.length; i += 37) {
      if (!(chunks[i + 35] & 1)) continue;
      const level = chunks[i + 36],
        count = chunks.readUInt16LE(i + 27),
        num = chunks.readUInt32LE(i + 29);
      const vo = chunks.readUInt32LE(i + 1),
        uv = chunks.readUInt32LE(i + 5),
        io = cd.indexBufferOffset + chunks.readUInt32LE(i + 22),
        paint = chunks.readUInt32LE(i + 13);
      const part = d.chunks[(i - head) / 37];
      const ref = d.materials[part?.materialID ?? 0];
      const graph = ref?.import ?? r.chunks[ref?.chunk]?.properties.baseMaterial?.import;
      // The game uses these volumes for occlusion. Drawing them seals open structures.
      if (/\/(?:volume|shadowmesh|m_fake_light_volume)\.w2mg$/.test(graph)) continue;
      if (!graph && !config.surface?.(path)) {
        if (/^baron_tallboy_top_open_.*_shutter$/.test(name) && part.materialID === 1) continue;
        bare += num;
        continue;
      }
      // This window's non-emissive variant has the same 228 frame indices and a bound wood material.
      const frame =
        name === "bob_rich_house_02_window_04" && graph?.endsWith("/defaults/mesh.w2mg");
      const surface = frame
        ? surfaceOf(r, {
            import:
              "dlc/bob/data/environment/textures/common_materials/upper_city/bob_rich_wood_dark.w2mi",
          })
        : graph?.endsWith("/transparent_reflective.w2mg")
          ? "@water"
          : (surfaceOf(r, ref) ??
            config.surface?.(path) ??
            (name === "witch_huntershq_exterior_b"
              ? "environment/textures_tileable/plaster/rich_brick_plaster.xbm"
              : undefined));
      if (surface === "undrawn") continue;
      // Slivers left on the engine's default material have no surface to show.
      if (!surface && graph?.endsWith("/defaults/mesh.w2mg")) {
        bare += num;
        continue;
      }
      drawn += num;
      (levels[level] ??= []).push({
        step: chunks[i] === 3 ? 16 : 8,
        count,
        num,
        vo,
        uv,
        io,
        paint,
        surface,
        alpha:
          masked(r, ref) ||
          /\/(?:moss_large|fishing_net|prp_poor_trader_tarp_d)\.xbm$/.test(surface),
        overlay: config.snowCover ? cover(r, ref) : undefined,
      });
    }

    if (bare) notes.push([path, instances.length, bare / 3, (bare + drawn) / 3]);
    const important =
      /road_sign|^board_|place_of_power|roof|thatched_smallest|windmill_base|griff_tower|thatched_house_corner$|guard_tower|tawern_.*_wood$/.test(
        name,
      );
    const structural =
      /^griff|^grif_|^red_brick|^bridge_|^wall_|^old_village|^thatched_house_.*walls?$|^kaer_trodle_port_wooden_bridge/.test(
        name,
      );
    const options = Object.values(levels);
    const detail = chooseLevel(
      options,
      cd,
      buf,
      size,
      important || config.fullDetail?.(name) || /windmill|_door|shutter|board_adv/.test(name),
      structural || /platform|_support|_beam|pillar|stair|wall|bridge/.test(name),
    );
    const level = options[detail];
    if (!level) return;
    const points = [],
      indices = [];
    const table = new Map();
    // Up in the space of the mesh, averaged over its placements. Copies turned every way cancel out.
    const up = [0, 0, 0];
    for (const { m } of instances)
      for (let k = 0; k < 3; k++)
        up[k] += m[3 * k + 2] / Math.hypot(m[3 * k], m[3 * k + 1], m[3 * k + 2]) / instances.length;
    const addPoint = (v) => {
      const key = v.join();
      let ix = table.get(key);
      if (ix === undefined) {
        ix = points.length;
        table.set(key, ix);
        points.push(v);
      }
      return ix;
    };
    for (const { step, count, num, vo, uv, io, paint, surface, alpha, overlay: cover } of level) {
      if (!surface) throw Error("Missing texture for " + name);
      // Approximate the painted blend with the nearest array slice for this triangle.
      const slices = surface.includes(".texarray") ? slicesOf(surface.split("|")[0]) : 0;
      const verts = new Map();
      const vertex = (j, id) => {
        const slot = slices ? id + "|" + j : j;
        if (verts.has(slot)) return verts.get(slot);
        if (j >= count) throw Error("Index outside chunk " + name);
        const xyz = ["X", "Y", "Z"].map((axis, k) =>
          Math.round(
            100 *
              (cd.quantizationOffset[axis] +
                (cd.quantizationScale[axis] * buf.readUInt16LE(vo + step * j + 2 * k)) / 65535),
          ),
        );
        const st = [0, 2].map((k) =>
          Math.max(
            -32767,
            Math.min(32767, Math.round(1024 * view.getFloat16(uv + 4 * j + k, true)) || 0),
          ),
        );
        const v = [...xyz, ...st, id, alpha];
        const ix = addPoint(v);
        verts.set(slot, ix);
        return ix;
      };
      for (let j = 0; j < num; j += 3) {
        const corners = [0, 2, 4].map((k) => buf.readUInt16LE(io + 2 * j + k));
        let id = surface;
        if (slices) {
          const green = corners.reduce((n, k) => n + buf.readUInt8(paint + 8 * k + 1), 0) / 3;
          id = config.slice
            ? config.slice(surface, green, () => slices)
            : surface + "#" + Math.min(slices - 1, Math.round(green / 16));
        }
        const [u, v, w] = corners.map((k) => vertex(k, id));
        if (u === v || v === w || u === w) continue;
        const face = [u, v, w];
        if (cover) {
          const [a, b, c] = face.map((i) => points[i]);
          const p = [0, 1, 2].map((k) => b[k] - a[k]),
            q = [0, 1, 2].map((k) => c[k] - a[k]);
          const n = [
            q[1] * p[2] - q[2] * p[1],
            q[2] * p[0] - q[0] * p[2],
            q[0] * p[1] - q[1] * p[0],
          ];
          const rise = (n[0] * up[0] + n[1] * up[1] + n[2] * up[2]) / Math.hypot(...n);
          // Whole faces are covered or not, so a wall that only leans a little stays bare.
          // A decal texture has holes that would show black.
          if (
            !/\/decals\//.test(cover.surface) &&
            rise > Math.max(0.35, (cover.from + cover.to) / 2)
          )
            for (const [k, i] of face.entries()) {
              const [x, y, z] = points[i];
              const st = [x, y].map((s) => Math.round((s * 1024) / 300));
              face[k] = addPoint([x, y, z, ...st, cover.surface, false]);
            }
        }
        indices.push(...face);
      }
    }
    if (!indices.length) return;
    const tier =
      important ||
      structural ||
      size >= 5 ||
      /wall|arch|platform|stairs|support|beam|pillar|bridge|windmill|floor|thatch|plank_set/.test(
        name,
      )
        ? 0
        : size >= 2
          ? 1
          : 2;
    // Keep long river meshes in range without changing their world coordinates.
    const reach = points.reduce(
      (n, p) => Math.max(n, Math.abs(p[0]), Math.abs(p[1]), Math.abs(p[2])),
      0,
    );
    if (reach > 32767) {
      const scale = Math.ceil(reach / 32767);
      for (const p of points) for (let k = 0; k < 3; k++) p[k] = Math.round(p[k] / scale);
      instances = instances.map((o) => ({ ...o, m: o.m.map((v, k) => (k < 9 ? v * scale : v)) }));
    }
    return { name, tier, instances, points, indices, detail, levels: options.length };
  };
}
