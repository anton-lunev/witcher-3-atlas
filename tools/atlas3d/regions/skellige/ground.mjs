import { readResource } from "../../../extract/cr2w.ts";

// Terrain elevation at full resolution. Tiles are read once.
export function relief(game, { dir, x, y, size, low, high, count, res }) {
  const tiles = new Map();
  const side = count * res;
  const index = (n) => Math.max(0, Math.min(side - 1, Math.floor((n / size) * side)));
  return (px, py) => {
    const i = index(px - x),
      j = index(py - y);
    const name = "tile_" + Math.floor(j / res) + "_x_" + Math.floor(i / res) + "_res" + res;
    let tile = tiles.get(name);
    if (!tile) {
      tile = Buffer.from(game.read(dir + "terrain_tiles/" + name + ".w2ter.1.buffer"));
      tiles.set(name, tile);
    }
    const at = 2 * ((j % res) * res + (i % res));
    return low + ((high - low) * tile.readUInt16LE(at)) / 65535;
  };
}

export function bounds(game) {
  const known = new Map();
  return (path) => {
    if (!known.has(path))
      known.set(path, readResource(game, path).chunks[0].properties.boundingBox);
    return known.get(path);
  };
}
