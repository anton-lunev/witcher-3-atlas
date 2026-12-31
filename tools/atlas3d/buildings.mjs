import { readResource } from "../extract/cr2w.ts";
import { roadLayer } from "./roads.mjs";
import { openGame } from "../extract/game.ts";
import { openFile } from "../extract/files.ts";
import { openTextureCache } from "../extract/textures.ts";
import { decodeDxt1, decodeDxt5 } from "../extract/dxt.ts";
import { writeFileSync } from "node:fs";
import { inflateSync, gzipSync } from "node:zlib";
import { chromium } from "playwright";
import sharp from "sharp";
import { options, settings } from "./world.mjs";
import { placements } from "./placements.mjs";
import { portals } from "./portals.mjs";
import { reader } from "./model.mjs";
import { openCloth } from "./cloth.mjs";
import { decodeBC7 } from "./bc7.mjs";
const g = openGame(process.argv[2]);
const world = options(g);
const { folder } = world;
const config = await settings(world.id);
const tc = openTextureCache(g.textureCache),
  f = openFile(g.textureCache),
  cloth = openCloth(process.argv[2]);
let browser, page;
const audit = {
  unknownSectors: 0,
  unreadableStreams: [],
  invalid: [],
  excluded: [],
  bounds: [],
  skippedChunks: [],
  undrawn: [],
};
const flats = { ...config.flats, "@water": "#417070", "@black": "#161514", "@grey": "#77736b" };
// Some textures, mostly of distant buildings, are stored in their resource and not in the cache.
const stored = new Map();
function texture(path) {
  const cached = tc.find(path);
  if (cached || !g.find(path)) return cached;
  if (!stored.has(path)) {
    const c = readResource(g, path).chunks[0];
    const b = Buffer.from(c.tail);
    const [width, height, , size] = [8, 12, 16, 20].map((i) => b.readUInt32LE(i));
    const format = { TCM_DXTNoAlpha: 7, TCM_DXTAlpha: 8 }[c.properties.compression];
    const raw = b.subarray(28, 28 + size);
    const whole = format && raw.length === width * height * (format === 7 ? 0.5 : 1);
    stored.set(path, whole ? { width, height, format, raw } : undefined);
  }
  return stored.get(path);
}
const entryOf = (key) => texture(key.split(/[~#]/)[0]);
function priorityOf(path, items) {
  const name = items[0].name;
  const essential =
    /road_sign|board_base|place_of_power|windmill|gatehouse|temple|palace|lighthouse|castle|fortress|watchtower|cathedral|city_wall|bridge|citadel|monastery|tavern|tawern|keep_|harbo[u]?r|rampart|roof|tower|landmark/.test(
      name,
    );
  const large =
    /architecture|building|rock_cliff|ruin|platform|house|castle|entrance|gate|village|facade|wall|stairs|chimney/.test(
      path,
    );
  return (config.priority?.(path, items) ?? 0) + (essential ? 1e7 : large ? 1e5 : 0) + items.length;
}
try {
  await config.prepare?.({ game: g, world, region: world });
  const buried = config.buried?.(g, readResource, world);
  // The height field spans terrain cutouts, so buried cave walls can still be in view.
  const openings = config.caveShell ? portals(g, world, process.argv[4]) : [];
  const atEntrance = ({ name, m }) =>
    config.caveShell?.test(name) &&
    openings.some(
      ({ x, y, bottom, z }) =>
        m[11] >= bottom - 10 && m[11] <= z + 15 && (x - m[9]) ** 2 + (y - m[10]) ** 2 <= 18 ** 2,
    );
  const selection = openings.length
    ? {
        ...config,
        placed: (item) => (atEntrance(item) ? true : config.placed?.(item)),
        drop: (item) => !atEntrance(item) && config.drop?.(item),
      }
    : config;
  const roads = roadLayer(world);
  const groups = {
    ...placements(g, world, audit, selection, roads),
    ...config.plants?.(g, readResource, world),
  };
  config.addPlacements?.(groups);
  audit.roads = await roads.save();
  for (const [path, items] of Object.entries(groups)) {
    const kept = [],
      reasons = {};
    const hidden = buried?.(path);
    for (const item of items) {
      const reason = hidden?.(item) && !atEntrance(item) ? "buried" : config.omit?.(path, item);
      if (reason) reasons[reason] = (reasons[reason] ?? 0) + 1;
      else kept.push(item);
    }
    for (const [reason, n] of Object.entries(reasons)) audit.excluded.push([path, n, reason]);
    if (kept.length) groups[path] = kept;
    else delete groups[path];
  }
  const queue = Object.entries(groups).sort(
    ([p, a], [q, b]) => priorityOf(q, b) - priorityOf(p, a) || p.localeCompare(q),
  );
  const read = reader(
    g,
    cloth,
    audit.bounds,
    (path) => entryOf(path)?.slices ?? 1,
    audit.skippedChunks,
    config,
  );
  const textures = new Map();
  const shapes = [];
  const cutouts = new Set(),
    opaque = new Set();
  let bytesUsed = 0;
  const maxBytes = Number(process.env.ATLAS3D_GEOMETRY_MIB ?? config.geometryMiB ?? 32) * 1024 ** 2;
  const roof = "village_thatched_roof_old_alpha.xbm";
  const roofPath = tc.entries.find((e) => e.path.endsWith("/" + roof))?.path;
  if (!roofPath) throw Error("Roof texture is absent");
  textures.set(roofPath, 0);
  for (const [path, instances] of queue) {
    let s;
    if (config.exclude?.(path, instances)) {
      audit.excluded.push([path, instances.length, "regional filter"]);
      continue;
    }
    if (bytesUsed >= maxBytes) {
      audit.excluded.push([path, instances.length, "geometry budget"]);
      continue;
    }
    try {
      const n = audit.bounds.length;
      s = path.endsWith(".srt")
        ? config.readPlant(
            g,
            path,
            instances,
            (end) => tc.entries.find((e) => e.path.endsWith(end))?.path,
          )
        : read(path, instances);
      if (!s) {
        audit.undrawn.push([path, instances.length]);
        continue;
      }
      if (audit.bounds.length !== n) throw Error("Bounds disagree with the authored transform");
      if (
        !s.indices.length ||
        s.indices.length % 3 ||
        s.points.length >= 65536 ||
        s.points.some((v) => v.slice(0, 5).some((k) => !Number.isFinite(k) || Math.abs(k) > 32767))
      )
        throw Error("Geometry cannot be packed");
      const materials = new Set(s.points.map((v) => v[5]));
      for (const key of materials)
        if (!flats[key] && ![7, 8, 10].includes(entryOf(key)?.format))
          throw Error("Unavailable texture " + key);
      if (textures.size + [...materials].filter((k) => !textures.has(k)).length > 1536) {
        audit.excluded.push([path, instances.length, "texture count"]);
        continue;
      }
      for (const v of s.points) {
        (v[6] ? cutouts : opaque).add(v[5]);
        textures.set(v[5], (textures.get(v[5]) ?? 0) + instances.length);
      }
      bytesUsed += instances.length * 48 + s.points.length * 12 + s.indices.length * 2;
      shapes.push(s);
    } catch (e) {
      if (!(e instanceof Error)) throw e;
      audit.invalid.push([path, instances.length, e.message]);
    }
  }
  if (config.parse && textures.size > 513) {
    const merged = mergeTints(textures, config.parse, 513);
    for (const shape of shapes)
      for (const point of shape.points) point[5] = merged.get(point[5]) ?? point[5];
    for (const [key, target] of merged)
      for (const set of [cutouts, opaque]) if (set.has(key)) set.add(target);
    audit.mergedTints = merged.size;
  }
  writeFileSync(folder + "audit.json", JSON.stringify(audit));
  console.log(world.id, {
    groups: queue.length,
    models: shapes.length,
    bytesUsed,
    unknownSectors: audit.unknownSectors,
    unreadable: audit.unreadableStreams.length,
    invalid: audit.invalid.length,
    excluded: audit.excluded.length,
  });
  if (!shapes.length) throw Error("No geometry could be packed for " + world.id);
  const sorted = [...textures.keys()].sort((a, b) => textures.get(b) - textures.get(a));
  const base = (p) => p.split("/").at(-1).slice(0, -4);
  const priority =
    /flag|cloth|tent|rag_wawing|roof|tile_floor_castle|road_signs|board|brick|plaster|plain_wood|old_village_bridge|poor_wood|village_wood|ground_sand|grass_mossy|wood_ends|rock_cliff|place_of_power|wall|stone|hay_|burned_wood|thatch|tawern/;
  const chosen = sorted.filter(
    (p) => !p.startsWith("@") && (priority.test(p) || p.includes("/quercus_deform/")),
  );
  const materialIndex = new Map(),
    images = [],
    extras = [];
  const diffusePaths = [...new Set([...sorted.slice(0, 55), ...chosen, ...sorted])]
    .filter((p) => !p.startsWith("@") && base(p) !== "village_thatched_roof_old_alpha")
    .slice(
      0,
      Math.min(256, Math.max(sorted.length - 257, Math.min(192, Math.ceil(sorted.length * 0.53)))),
    );
  const pages = smallPropPages(sorted, diffusePaths, shapes);
  for (const path of sorted) {
    if (flats[path]) {
      const water = await sharp({
        create: { width: 128, height: 128, channels: 3, background: flats[path] },
      })
        .webp()
        .toBuffer();
      materialIndex.set(path, 8192 + extras.length);
      extras.push(water.toString("base64"));
      continue;
    }
    const e = entryOf(path);
    if (!e || ![7, 8, 10].includes(e.format)) throw Error("Unresolved material " + path);
    let offset = e.page * 4096,
      w = e.width,
      h = e.height;
    while (
      !e.raw &&
      Math.max(w, h) > (base(path) === "village_thatched_roof_old_alpha" ? 2048 : 512) &&
      Math.min(w, h) >= 8
    ) {
      offset += 9 + Buffer.from(f.read(offset, 4)).readUInt32LE(0);
      w /= 2;
      h /= 2;
    }
    const bytes = e.raw ? 0 : Buffer.from(f.read(offset, 4)).readUInt32LE(0);
    const mip = e.raw ?? inflateSync(f.read(offset + 9, bytes));
    const look = config.parse?.(path);
    const slice =
      (look?.slice ?? Number(path.split("#")[1] ?? 0)) * w * h * (e.format === 7 ? 0.5 : 1);
    const raw = mip.subarray(slice, slice + w * h * (e.format === 7 ? 0.5 : 1));
    if (raw.length < w * h * (e.format === 7 ? 0.5 : 1)) throw Error("Short texture " + path);
    if (e.format === 10 && !browser) {
      browser = await chromium.launch({
        channel: "chromium",
        args: ["--enable-gpu", "--use-angle=d3d11"],
      });
      page = await browser.newPage();
    }
    const pixels =
      e.format === 10
        ? await decodeBC7(page, raw, w, h)
        : (e.format === 7 ? decodeDxt1 : decodeDxt5)(raw, w, h);
    config.material?.(path, pixels, w, h);
    const big = base(path) === "village_thatched_roof_old_alpha";
    const size = big ? 1024 : diffusePaths.includes(path) ? 256 : 128;
    const cell = pages.get(path);
    if (cell) {
      cell.page[cell.index] = {
        input: await sharp(pixels, { raw: { width: w, height: h, channels: 4 } })
          .removeAlpha()
          .resize(56, 56, { fit: "fill" })
          .extend({ top: 4, bottom: 4, left: 4, right: 4, extendWith: "copy" })
          .png()
          .toBuffer(),
        left: cell.left,
        top: cell.top,
      };
      continue;
    }
    // A material can use alpha for gloss on one mesh and holes on another.
    const source = () => sharp(pixels, { raw: { width: w, height: h, channels: 4 } });
    const resize = (image) => image.resize(size, size, { fit: "fill" });
    const mixed = cutouts.has(path) && opaque.has(path);
    let img;
    if (mixed) {
      const colour = await source().removeAlpha().raw().toBuffer();
      const raw = await resize(sharp(colour, { raw: { width: w, height: h, channels: 3 } }))
        .raw()
        .toBuffer();
      const alpha = await resize(source().extractChannel(3)).raw().toBuffer();
      img = sharp(raw, { raw: { width: size, height: size, channels: 3 } }).joinChannel(alpha, {
        raw: { width: size, height: size, channels: 1 },
      });
    } else {
      if (!big && !cutouts.has(path)) for (let j = 3; j < pixels.length; j += 4) pixels[j] = 255;
      img = resize(source());
    }
    // Preserve thin blades in the lower mips of the shared grass cutout.
    if (path.endsWith("/grass_common.dds")) img.linear([0.91, 0.91, 0.8, 1.95], [0, 0, 0, 0]);
    if (look?.mul) img.linear([...look.mul, 1], [...look.add.map((v) => v * 255), 0]);
    if (/haystack_(alpha|base|branch)\.xbm$/.test(path))
      img.linear([1.08, 0.92, 0.65, 1], [0, 0, 0, 0]);
    if (/_(villager|dwarf|beggar)_corpse_d|beggar_corpse_d/.test(path))
      img.modulate({ saturation: 0.42 });
    if (!big && !cutouts.has(path)) img.removeAlpha();
    const data = await img
      .webp({ quality: big ? 77 : 66, alphaQuality: 70, exact: mixed })
      .toBuffer();
    if (big) {
      materialIndex.set(path, 0);
      writeFileSync(folder + "roof.webp", data);
    } else {
      if (size === 128) {
        materialIndex.set(path, 8192 + extras.length);
        extras.push(data.toString("base64"));
        continue;
      }
      images.push(data.toString("base64"));
      materialIndex.set(path, 4096 + images.length - 1);
    }
  }
  for (const { key, page, index } of pages.values()) {
    if (index !== 0) continue;
    const data = await sharp({
      create: { width: 128, height: 128, channels: 3, background: "#000" },
    })
      .composite(page)
      .webp({ quality: 82 })
      .toBuffer();
    materialIndex.set(key, 8192 + extras.length);
    extras.push(data.toString("base64"));
  }
  if (images.length > 256 || extras.length > 256) throw Error("Material index overflow");

  const headers = [],
    packets = [],
    report = [];

  for (const { name, tier, instances, points, indices, detail, levels } of shapes) {
    if (points.length >= 65536) throw Error(name);
    const data = new Int16Array(points.length * 6);
    for (let i = 0; i < points.length; i++) {
      const v = points[i];
      const id = materialIndex.get(v[5]);
      if (id === undefined) throw Error(name + " unresolved material " + v[5]);
      for (let k = 0; k < 5; k++) {
        if (!Number.isFinite(v[k])) throw Error(name + " invalid coordinate");
        const n = k >= 3 ? Math.max(-32767, Math.min(32767, v[k])) : v[k];
        data[i + k * points.length] = n - (i ? points[i - 1][k] : 0);
      }
      data[i + points.length * 5] = id + (v[6] ? 16384 : 0);
    }
    const ix = Uint16Array.from(indices, (a, i) => a - (indices[i - 1] ?? 0));
    const placements = new Int32Array(instances.length * 12);
    for (const [j, { m }] of instances.entries())
      for (let i = 0; i < 12; i++)
        placements[12 * j + i] = Math.round(m[i] * (i < 9 ? 10000 : 100));
    headers.push([tier, instances.length, points.length, indices.length]);
    packets.push(Buffer.from(placements.buffer), Buffer.from(data.buffer), Buffer.from(ix.buffer));
    report.push({
      name,
      detail,
      levels,
      tri: indices.length / 3,
      tier,
      materials: [...new Set(points.map((v) => v[5]))],
      masked: [...new Set(points.filter((v) => v[6]).map((v) => v[5]))],
      slots: [...new Set(points.map((v) => materialIndex.get(v[5]) + (v[6] ? 16384 : 0)))],
      instances: instances.map((o) => [
        o.file,
        ...o.m.slice(9).map((n) => Math.round(n * 100) / 100),
      ]),
    });
  }

  const raw = Buffer.concat(packets);
  const packed = gzipSync(raw, { level: 7 });
  console.log({
    compressed: packed.length,
    raw: raw.length,
    tex: images.length + extras.length + 1,
    texbytes: images.reduce((n, p) => n + p.length, 0),
    maskedTextures: cutouts.size,
  });
  writeFileSync(
    folder + "texture-index.json",
    JSON.stringify(Object.fromEntries([...materialIndex].map(([path, id]) => [id, path]))),
  );
  writeFileSync(folder + "inventory.json", JSON.stringify(report));
  writeFileSync(
    folder + "buildings.json",
    JSON.stringify({ headers, packed: packed.toString("base64"), images, extras }),
  );
} finally {
  f.close();
  tc.close();
  cloth.close();
  await browser?.close();
  g.close();
}

// Four tiny, opaque props can share one layer if none wraps its UVs. Gutter texels protect lower mips.
function smallPropPages(sorted, diffusePaths, shapes) {
  const cells = new Map();
  const count = Math.ceil((sorted.length - 513) / 3);
  if (count <= 0) return cells;
  const eligible = new Set(sorted.filter((p) => !p.startsWith("@") && !diffusePaths.includes(p)));
  for (const { tier, points } of shapes)
    for (const [, , , u, v, path, masked] of points)
      if (tier !== 2 || masked || u < 0 || u > 1024 || v < 0 || v > 1024) eligible.delete(path);
  const paths = [...eligible].reverse();
  if (paths.length < count * 4) throw Error("More than two sheets of 256 layers");
  for (let i = 0; i < count; i++) {
    const group = paths.slice(i * 4, i * 4 + 4);
    const key = group.join("|");
    const page = [];
    group.forEach((path, index) =>
      cells.set(path, { key, page, index, left: (index % 2) * 64, top: (index >> 1) * 64 }),
    );
  }
  for (const { points } of shapes)
    for (const p of points) {
      const cell = cells.get(p[5]);
      if (!cell) continue;
      p[3] = (cell.left + 4) * 8 + Math.round((p[3] * 56) / 128);
      p[4] = (cell.top + 4) * 8 + Math.round((p[4] * 56) / 128);
      p[5] = cell.key;
    }
  return cells;
}

// Keep the most-used tint for every texture and spend remaining layers on the largest colour errors.
function mergeTints(textures, parse, limit) {
  const groups = Map.groupBy(
    [...textures.keys()].sort((a, b) => textures.get(b) - textures.get(a)),
    (key) => key.split("~")[0],
  );
  const pending = [];
  const tone = (key) => {
    const { mul = [1, 1, 1], add = [0, 0, 0] } = parse(key);
    return mul.map((m, i) => 0.55 * m + add[i]);
  };
  for (const [first, ...rest] of groups.values()) {
    for (const key of rest) pending.push({ key, rgb: tone(key), near: first, error: Infinity });
  }
  function compare(entry, key) {
    const rgb = tone(key);
    const d = entry.rgb.reduce((s, v, i) => s + (v - rgb[i]) ** 2, 0);
    if (d < entry.error) {
      entry.error = d;
      entry.near = key;
    }
  }
  for (const e of pending) compare(e, e.near);
  const score = (e) => e.error * textures.get(e.key);
  for (let i = groups.size; i < limit; i++) {
    const pick = pending.reduce((a, b) => (score(a) > score(b) ? a : b));
    if (!pick.error) break;
    pending.splice(pending.indexOf(pick), 1);
    for (const e of pending)
      if (e.key.split("~")[0] === pick.key.split("~")[0]) compare(e, pick.key);
  }
  const merged = new Map();
  for (const { key, near } of pending) {
    textures.set(near, textures.get(near) + textures.get(key));
    textures.delete(key);
    merged.set(key, near);
  }
  return merged;
}
