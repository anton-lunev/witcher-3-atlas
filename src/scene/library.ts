import { PackError } from "./pack-error.ts";
import type { Pack } from "./pack.ts";

// The vertex material id: a layer, the sheet it lies in, and whether its texture cuts holes.
export const SHEET_STRIDE = 4096;
export const CUTOUT = 4 * SHEET_STRIDE;

export interface Model {
  readonly preview?: true;
  // 0 draws at every distance, 1 and 2 only closer in, 3 thins tall trees.
  readonly tier: number;
  // Interleaved x, y, z in centimetres, u and v in 1/1024, and the material id.
  readonly vertices: Int16Array;
  readonly indices: Uint16Array;
  readonly radius: number;
  readonly cutout: boolean;
}

const PLANES = 6;
const MATERIAL_PLANE = 5;

interface LibrarySections {
  readonly count: number;
  readonly index: Uint32Array;
  readonly stored: Int16Array;
  readonly deltas: Uint16Array;
}

export function librarySections(pack: Pack, count: number): LibrarySections {
  return {
    count,
    index: pack.read("models", "u32"),
    stored: pack.read("vertices", "i16"),
    deltas: pack.read("indices", "u16"),
  };
}

export function readLibrary(pack: Pack, count: number) {
  return decodeLibrary(librarySections(pack, count));
}

export function decodeLibrary({
  count,
  index,
  stored,
  deltas,
}: LibrarySections): ReadonlyArray<Model> {
  if (index.length !== 3 * count) throw new PackError("a library with another model count");
  // Transfer one vertex buffer and one index buffer per library, even in the dense city packs.
  const decodedVertices = new Int16Array(stored.length);
  const decodedIndices = new Uint16Array(deltas.length);
  let vertexAt = 0;
  let indexAt = 0;
  const models = Array.from({ length: count }, (_, model): Model => {
    const tier = index[3 * model]!;
    const points = index[3 * model + 1]!;
    const corners = index[3 * model + 2]!;
    if (points > 65536 || vertexAt + PLANES * points > stored.length || corners % 3)
      throw new PackError(`model ${model} has an invalid mesh size`);
    const vertices = decodedVertices.subarray(vertexAt, vertexAt + PLANES * points);
    let reach = 0;
    let cutout = false;
    for (let plane = 0; plane < PLANES; plane++) {
      const planeAt = vertexAt + plane * points;
      let last = 0;
      for (let point = 0; point < points; point++) {
        const value = stored[planeAt + point]!;
        last = plane === MATERIAL_PLANE ? value : ((last + value) << 16) >> 16;
        vertices[PLANES * point + plane] = last;
        if (plane < 3) reach = Math.max(reach, Math.abs(last));
        else if (plane === MATERIAL_PLANE && value >= CUTOUT) cutout = true;
      }
    }
    vertexAt += PLANES * points;
    if (indexAt + corners > deltas.length)
      throw new PackError(`model ${model} has a corner without a vertex`);
    const indices = decodedIndices.subarray(indexAt, indexAt + corners);
    let corner = 0;
    for (let at = 0; at < corners; at++) {
      corner = (corner + deltas[indexAt + at]!) & 0xffff;
      if (corner >= points) throw new PackError(`model ${model} has a corner without a vertex`);
      indices[at] = corner;
    }
    indexAt += corners;
    // Room for a placement's own scale.
    return { tier, vertices, indices, cutout, radius: reach * 0.022 + 3 };
  });
  if (vertexAt !== stored.length || indexAt !== deltas.length)
    throw new PackError("a library with bytes left over");
  return models;
}

export interface TreeShape {
  readonly vertices: Uint16Array;
  readonly indices: Uint16Array;
}
export const readShape = (pack: Pack, name: string): TreeShape => ({
  vertices: pack.read(`${name}.vertices`, "u16"),
  indices: pack.read(`${name}.indices`, "u16"),
});
