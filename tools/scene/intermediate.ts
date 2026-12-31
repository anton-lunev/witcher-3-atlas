import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Schema } from "effect";
import { CUTOUT, SHEET_STRIDE } from "../../src/scene/library.ts";
import { readJson } from "../read-json.ts";
import { underground } from "./underground.ts";
import type { ModelSource, SceneSource, ShapeSource, SpeciesSource } from "./source.ts";

const CELLS = 512;
const SPLIT = 4;
const LINE = SPLIT + 1;
const TREE_BYTES = 5;
// The roof sheet's light, and the thatch that shows through its holes, as in the prototype.
const ROOF_TINT = [0.95, 0.88, 0.81] as const;
const ROOF_UNDERLAY = [0.05, 0.22] as const;
// The converters store heights in thirds of a metre; the prototype drew each kind this much larger.
const KIND_SCALE = [1.25, 0.63, 1.17, 1.17] as const;

const Buildings = Schema.Struct({
  headers: Schema.Array(Schema.Tuple([Schema.Int, Schema.Int, Schema.Int, Schema.Int])),
  packed: Schema.String,
  images: Schema.Array(Schema.String),
  extras: Schema.Array(Schema.String),
});
const Shape = Schema.Tuple([Schema.String, Schema.String]);
const Trees = Schema.Array(
  Schema.Struct({
    name: Schema.String,
    height: Schema.Finite,
    geometry: Schema.Tuple([Shape, Shape]),
    img: Schema.optionalKey(Schema.NullOr(Schema.String)),
  }),
);
const World = Schema.Struct({
  id: Schema.String,
  x: Schema.Finite,
  y: Schema.Finite,
  size: Schema.Finite,
  treeUnit: Schema.Finite,
  water: Schema.Union([
    Schema.Literal(false),
    Schema.Struct({ level: Schema.Finite }),
    Schema.Struct({ grid: Schema.Literal(true) }),
  ]),
});

const decode = <S extends Schema.ConstraintDecoder<unknown>>(file: string, schema: S): S["Type"] =>
  Schema.decodeUnknownSync(schema)(readJson(file));
const base64 = (text: string): Uint8Array => new Uint8Array(Buffer.from(text, "base64"));
/** A copy, because a pooled buffer may not start on an element. */
const unzipped = (text: string): ArrayBuffer => {
  const bytes = gunzipSync(Buffer.from(text, "base64"));
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return copy.buffer;
};

/** The prototype numbered roofs 0, facades from 1 and props from 256, and added 512 for holes. */
export function prototypeMaterial(id: number): number {
  const layer = id & 511;
  const sheet =
    layer === 0 ? 0 : layer < 256 ? SHEET_STRIDE + layer - 1 : 2 * SHEET_STRIDE + layer - 256;
  return sheet + (id >= 512 ? CUTOUT : 0);
}

function readModels(
  { headers, packed }: typeof Buildings.Type,
  material: (id: number) => number,
): ReadonlyArray<ModelSource> {
  const bytes = unzipped(packed);
  let at = 0;
  const take = (length: number): ArrayBuffer => {
    const part = bytes.slice(at, at + length);
    if (part.byteLength !== length) throw new Error("buildings.json ends inside a model");
    at += length;
    return part;
  };
  const models = headers.map(([tier, instances, points, corners]): ModelSource => {
    const placements = new Int32Array(take(48 * instances));
    const vertices = new Int16Array(take(12 * points));
    for (let point = 5 * points; point < vertices.length; point++)
      vertices[point] = material(vertices[point]!);
    return { tier, placements, vertices, indices: new Uint16Array(take(2 * corners)) };
  });
  if (at !== bytes.byteLength) throw new Error("buildings.json has bytes left over");
  return models;
}

const shapeOf = ([vertices, indices]: typeof Shape.Type): ShapeSource => ({
  vertices: new Uint16Array(unzipped(vertices)),
  indices: new Uint16Array(unzipped(indices)),
});

function readSpecies(file: string): ReadonlyArray<SpeciesSource> {
  const models = decode(file, Trees);
  // A dead tree has no leaves of its own; the prototype gave it the pine's.
  const leaf = models[2]?.img;
  return models.map(({ name, height, geometry: [near, mid], img }, kind) => {
    const image = img ?? leaf;
    if (image === undefined || image === null) throw new Error(`${name} has no leaf texture`);
    return {
      name,
      height,
      span: name === "pinus_mugo_dead" ? 4 : 1.45,
      step: (KIND_SCALE[kind] ?? 1) / 3,
      near: shapeOf(near),
      mid: shapeOf(mid),
      leaf: base64(image),
    };
  });
}

interface Folder {
  readonly dir: string;
  readonly trees: string;
  readonly surfaces: Uint8Array;
  readonly ground: Uint8Array;
  readonly world: typeof World.Type;
  readonly material: (id: number) => number;
}

function readFolder({ dir, trees, surfaces, ground, world, material }: Folder): SceneSource {
  const sections = decode(join(dir, "map.json"), Schema.Array(Schema.String)).map(unzipped);
  const [steps, roads, cover, vegetation, mask, fine, atmosphere] = sections;
  if (!steps || !roads || !cover || !vegetation || !mask || !fine)
    throw new Error("map.json holds fewer than six sections");
  const side = CELLS + 1;
  const deltas = new Int16Array(steps);
  if (deltas.length !== side ** 2) throw new Error("map.json holds a height grid of another size");
  const grid = new Float32Array(deltas.length);
  let height = 0;
  for (const [at, delta] of deltas.entries()) {
    height = at % side === 0 ? delta : height + delta;
    grid[at] = height / 10;
  }
  const refined = new Uint8Array(mask);
  const cells = Uint32Array.from([...refined.keys()].filter((cell) => refined[cell] === 1));
  const heights = new Int16Array(fine);
  if (heights.length !== cells.length * LINE ** 2)
    throw new Error("map.json holds detailed heights for other cells than its mask");
  const records = new DataView(vegetation);
  const index = join(dir, "texture-index.json");
  const textures = existsSync(index) ? readJson(index) : undefined;
  const waterSlot =
    textures && typeof textures === "object"
      ? Object.entries(textures).find(([, path]) => path === "@water")?.[0]
      : undefined;
  const buildings = decode(join(dir, "buildings.json"), Buildings);
  const openings = join(dir, "openings.i16");
  const rooms = join(dir, "underground.json");
  return {
    ...(existsSync(rooms) ? { underground: underground(rooms) } : {}),
    ...(existsSync(openings)
      ? { openings: new Int16Array(Uint8Array.from(readFileSync(openings)).buffer) }
      : {}),
    region: world.id,
    world: { minX: world.x, minY: world.y, size: world.size },
    heights: { grid, cells: CELLS },
    patches: { split: SPLIT, step: 0.01, cells, heights },
    ...(waterSlot !== undefined && { waterSlot: Number(waterSlot) }),
    water:
      world.water === false
        ? undefined
        : "level" in world.water
          ? world.water.level
          : new Float32Array(new Uint8Array(readFileSync(join(dir, "water.f32"))).buffer),
    roads: new Uint8Array(roads),
    cover: new Uint8Array(cover),
    ...(atmosphere && { atmosphere: new Uint8Array(atmosphere) }),
    ground,
    surfaces,
    sheets: {
      roof: { size: 1024, images: [new Uint8Array(readFileSync(join(dir, "roof.webp")))] },
      facade: { size: 256, images: buildings.images.map(base64) },
      prop: { size: 128, images: buildings.extras.map(base64) },
    },
    roofTint: ROOF_TINT,
    roofUnderlay: ROOF_UNDERLAY,
    models: readModels(buildings, material),
    species: readSpecies(trees),
    trees: Array.from({ length: vegetation.byteLength / TREE_BYTES }, (_, at) => {
      const start = TREE_BYTES * at;
      const kind = records.getUint8(start + 4);
      return {
        kind: kind >> 6,
        x: records.getInt16(start, true) * world.treeUnit,
        y: records.getInt16(start + 2, true) * world.treeUnit,
        height: kind & 63,
      };
    }),
  };
}

/** The accepted White Orchard prototype, `reference/white-orchard`. */
export function readPrototype(dir: string): SceneSource {
  const [ground, surfaces] = decode(
    join(dir, "materials.json"),
    Schema.Tuple([Schema.String, Schema.String]),
  );
  return readFolder({
    dir,
    trees: join(dir, "trees.json"),
    ground: base64(ground),
    surfaces: base64(surfaces),
    world: {
      id: "white-orchard",
      x: -1000,
      y: -1000,
      size: 2000,
      treeUnit: 0.1,
      water: { level: 0 },
    },
    material: prototypeMaterial,
  });
}

/** One region of `tools/atlas3d`, by default in `reference/atlas3d/<region>`. */
export function readAtlas3d(root: string, region: string): SceneSource {
  const dir = join(root, region);
  const missing = ["world.json", "map.json", "buildings.json", "ground.webp", "roof.webp"].filter(
    (name) => !existsSync(join(dir, name)),
  );
  if (missing.length > 0) throw new Error(`${dir} lacks ${missing.join(", ")}`);
  return readFolder({
    dir,
    trees: join(root, "shared", "trees.json"),
    ground: new Uint8Array(readFileSync(join(dir, "ground.webp"))),
    surfaces: new Uint8Array(readFileSync(join(root, "shared", "surfaces.webp"))),
    world: decode(join(dir, "world.json"), World),
    material: (id) => id,
  });
}
