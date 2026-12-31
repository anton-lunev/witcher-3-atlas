// Leaves out placements that lie wholly under the terrain, such as crypts, cellars and caves.
export function buried(g, readResource, world) {
  const { dir, x, y, size, low, high, count, res } = world;
  const tiles = new Map();
  const extent = count * res;
  const index = (v) => Math.max(0, Math.min(extent - 1, Math.floor((v * extent) / size)));
  function ground(px, py) {
    const i = index(px - x),
      j = index(py - y);
    const key = Math.floor(j / res) + "_x_" + Math.floor(i / res);
    if (!tiles.has(key))
      tiles.set(
        key,
        Buffer.from(g.read(`${dir}terrain_tiles/tile_${key}_res${res}.w2ter.1.buffer`)),
      );
    return (
      low + ((high - low) * tiles.get(key).readUInt16LE(2 * ((j % res) * res + (i % res)))) / 65535
    );
  }
  return (path) => {
    const box = path.endsWith(".w2mesh") && readResource(g, path).chunks[0].properties.boundingBox;
    if (!box) return () => false;
    const { Min: a, Max: b } = box;
    return ({ m }) => {
      const corners = [a.X, b.X].flatMap((u) =>
        [a.Y, b.Y].flatMap((v) => [a.Z, b.Z].map((w) => [u, v, w])),
      );
      const at = corners.map(([u, v, w]) =>
        [0, 1, 2].map((k) => m[k + 9] + u * m[k] + v * m[k + 3] + w * m[k + 6]),
      );
      const top = Math.max(...at.map((p) => p[2]));
      const middle = [0, 1].map((k) => at.reduce((n, p) => n + p[k] / 8, 0));
      return [middle, ...at].every((p) => ground(p[0], p[1]) > top + 0.5);
    };
  };
}
