import { readResource } from "../extract/cr2w.ts";
export function canopy(game, world, heightAt, roads, spacing, grows) {
  const { dir, x: x0, y: y0, size } = world;
  const cells = new Map();
  const grid = spacing ? Math.ceil(size / spacing) : Math.min(960, Math.ceil(size / 6.25));
  const units = Math.max(
    1,
    Math.ceil(
      (Math.max(Math.abs(x0), Math.abs(y0), Math.abs(x0 + size), Math.abs(y0 + size)) * 10) / 32767,
    ),
  );
  let records = 0;
  const heights = new Map();
  // The top of the bounding box in the SpeedTree header.
  function heightOf(asset) {
    if (!game.find(asset)) return;
    if (!heights.has(asset)) {
      const srt = Buffer.from(game.read(asset));
      const at = srt.indexOf("SRT 07");
      const top = at < 0 ? 0 : srt.readFloatLE(at + 40);
      heights.set(asset, top > 0 && top < 100 ? top : undefined);
    }
    return heights.get(asset);
  }
  for (const {
    entry: { path },
  } of game.list(".flyr")) {
    if (!path.startsWith(dir)) continue;
    const resource = readResource(game, path);
    const bytes = Buffer.from(resource.chunks[0].tail);
    let pos = 0;
    function count() {
      let byte = bytes.readUInt8(pos++),
        n = byte & 63,
        more = byte & 64,
        k = 64;
      while (more) {
        byte = bytes.readUInt8(pos++);
        n += k * (byte & 127);
        k *= 128;
        more = byte & 128;
      }
      if (n > bytes.length) throw Error("Invalid vegetation count " + path);
      return n;
    }
    for (let section = 0; section < 2; section++) {
      const groups = count();
      for (let group = 0; group < groups; group++) {
        const index = -bytes.readInt32LE(pos) - 1;
        pos += 4;
        const n = count(),
          asset = resource.imports[index]?.path;
        if (pos + n * 24 > bytes.length || !asset) throw Error("Invalid foliage record " + path);
        if (asset.includes("/trees/") && !/branch|stump|broken_trunk/.test(asset)) {
          records += n;
          const top = heightOf(asset);
          const family =
            top < 2.6 || /bush_low|hedge|mugo|vine|lowest/.test(asset)
              ? 0
              : /dead|dry_|bald/.test(asset)
                ? 1
                : /pinus|abies|picea|juniperus/.test(asset)
                  ? 2
                  : 3;
          // Undo the prototype family scales applied by tools/scene/intermediate.ts.
          const typical =
            top !== undefined
              ? top / [1.25, 0.63, 1.17, 1.17][family]
              : [2, 5, 13, 10][family] * (/young|low|small/.test(asset) ? 0.63 : 1);
          for (let p = pos; p < pos + n * 24; p += 24) {
            const x = bytes.readFloatLE(p),
              y = bytes.readFloatLE(p + 4),
              z = bytes.readFloatLE(p + 8),
              scale = bytes.readFloatLE(p + 12);
            if (!Number.isFinite(x + y + z + scale)) throw Error("Non-finite tree " + path);
            if (grows && !grows(asset, x, y)) continue;
            const u = (x - x0) / size,
              v = (y - y0) / size;
            if (u < 0 || v < 0 || u >= 1 || v >= 1 || Math.abs(z - heightAt(u, v)) > 6) continue;
            if (roads[Math.floor(u * 2048) + (2047 - Math.floor(v * 2048)) * 2048] > 2) continue;
            const key = Math.floor(u * grid) + grid * Math.floor(v * grid);
            const h = typical * Math.min(1.4, Math.max(0.65, scale));
            if (!cells.has(key) || cells.get(key).h < h) cells.set(key, { x, y, h, family });
          }
        }
        pos += n * 24;
      }
    }
    if (pos !== bytes.length) throw Error("Unparsed foliage data " + path);
  }
  const vegetation = Buffer.alloc(5 * cells.size);
  let offset = 0;
  for (const key of [...cells.keys()].sort((a, b) => a - b)) {
    const { x, y, h, family } = cells.get(key);
    vegetation.writeInt16LE(Math.round((x * 10) / units), offset);
    vegetation.writeInt16LE(Math.round((y * 10) / units), offset + 2);
    vegetation[offset + 4] = family * 64 + Math.min(63, Math.max(1, Math.round(h * 3)));
    offset += 5;
  }
  return { vegetation, treeUnit: units / 10, records };
}
