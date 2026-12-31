import { Schema } from "effect";
import { SceneManifest } from "../../src/data/scene-schema.ts";
import { DRY } from "../../src/scene/terrain.ts";
import { hashedName } from "../hash.ts";
import { type Section, writeContainer } from "./container.ts";
import { overviewModel } from "./overview-model.ts";
import type { ModelSource, SceneSource, SheetSource, TreeSource } from "./source.ts";

export interface PackOptions {
  /** Chunk edge in height-grid cells; the whole region is one chunk without it. */
  readonly chunkCells?: number | undefined;
  readonly splitDetails?: boolean;
  readonly overviewModels?: boolean;
  /** Metres from the eye at which a chunk loads; always loaded without it. */
  readonly range?: number | undefined;
  readonly gzip?: (bytes: Uint8Array) => Uint8Array;
}
export interface PackedScene {
  /** The manifest's file name; every other path is relative to it. */
  readonly manifest: string;
  readonly files: ReadonlyMap<string, Uint8Array>;
}

const HEIGHT_STEP = 0.1;
const TREE_UNITS = 10;
const PLACEMENT = 12;
const LIBRARY_BYTES = 4_000_000;
const SHEET_BYTES = 3_000_000;

const decodeScene = Schema.decodeUnknownSync(SceneManifest);

function groupsOf<T>(items: ReadonlyArray<T>, size: (item: T) => number, limit: number) {
  const groups: Array<Array<T>> = [];
  let used = Infinity;
  for (const item of items) {
    if (used + size(item) > limit) {
      groups.push([]);
      used = 0;
    }
    used += size(item);
    groups.at(-1)!.push(item);
  }
  return groups;
}

const joined = <T extends Int16Array | Uint16Array | Int32Array>(
  parts: ReadonlyArray<T>,
  made: (length: number) => T,
): T => {
  const all = made(parts.reduce((total, { length }) => total + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
};

const librarySections = (models: ReadonlyArray<ModelSource>): Record<string, Section> => ({
  models: {
    type: "u32",
    data: Uint32Array.from(
      models.flatMap(({ tier, vertices, indices }) => [tier, vertices.length / 6, indices.length]),
    ),
  },
  vertices: {
    type: "i16",
    data: joined(
      models.map(({ vertices }) => vertices),
      (length) => new Int16Array(length),
    ),
  },
  indices: {
    type: "u16",
    data: joined(
      models.map(({ indices }) => indices),
      (length) => new Uint16Array(length),
    ),
  },
});

interface Cell {
  readonly key: number;
  readonly box: readonly [number, number, number, number];
  /** Placements per model of the source. */
  readonly placed: Map<number, Array<number>>;
  readonly patches: Array<number>;
  readonly trees: Array<TreeSource>;
}

// Pack models used together. A rare building should not make every village fetch the city.
function modelLibraries(
  models: ReadonlyArray<ModelSource>,
  chunks: ReadonlyArray<Cell>,
  tiers: number[],
  tier: number,
) {
  const users = models.map((): number[] => []);
  for (const { key, placed } of chunks) for (const model of placed.keys()) users[model]!.push(key);
  const matching = new Map<string, number[]>();
  for (const [id, keys] of users.entries()) {
    if (!keys.length || tiers[id] !== tier) continue;
    const key = keys.join(",");
    const group = matching.get(key);
    if (group) group.push(id);
    else matching.set(key, [id]);
  }
  const size = (id: number) => models[id]!.vertices.byteLength + models[id]!.indices.byteLength;
  const groups = [...matching.values()].flatMap((ids) =>
    groupsOf(ids, size, LIBRARY_BYTES).map((members) => ({
      members,
      chunks: new Set(users[members[0]!]!),
      bytes: members.reduce((sum, id) => sum + size(id), 0),
    })),
  );
  // Limit requests for props shared across many towns. Base libraries favor local landmarks.
  const total = groups.reduce((sum, group) => sum + group.bytes, 0);
  const budget = Math.max(
    tier === 0 ? chunks.filter((chunk) => chunk.placed.size).length : 0,
    Math.ceil(((tier === 0 ? 2 : 4) * total) / LIBRARY_BYTES),
  );
  while (groups.length > budget) {
    groups.sort((a, b) => b.bytes - a.bytes);
    const small = groups.pop()!;
    let best: (typeof groups)[number] | undefined;
    let cost = Infinity;
    for (const other of groups) {
      if (other.bytes + small.bytes > LIBRARY_BYTES) continue;
      let shared = 0;
      for (const key of small.chunks) if (other.chunks.has(key)) shared++;
      const extra =
        small.bytes * (other.chunks.size - shared) + other.bytes * (small.chunks.size - shared);
      if (extra < cost) {
        cost = extra;
        best = other;
      }
    }
    if (!best) {
      groups.push(small);
      break;
    }
    best.members.push(...small.members);
    best.bytes += small.bytes;
    for (const key of small.chunks) best.chunks.add(key);
  }
  return groups.map(({ members }) => members);
}

export function packScene(source: SceneSource, options: PackOptions = {}): PackedScene {
  const { world, heights, patches } = source;
  const { cells } = heights;
  const side = cells + 1;
  const spacing = world.size / cells;
  const files = new Map<string, Uint8Array>();
  const add = (name: string, extension: string, bytes: Uint8Array): string => {
    const file = hashedName(name, extension, bytes);
    files.set(file, bytes);
    return file;
  };
  const pack = (name: string, sections: Record<string, Section>): string =>
    add(name, "bin", writeContainer(sections, options.gzip));

  const edge = options.chunkCells ?? cells;
  const across = Math.ceil(cells / edge);
  const chunks = Array.from({ length: across ** 2 }, (_, key): Cell => {
    const west = (key % across) * edge;
    const south = Math.floor(key / across) * edge;
    return {
      key,
      box: [west, south, Math.min(cells, west + edge), Math.min(cells, south + edge)],
      placed: new Map(),
      patches: [],
      trees: [],
    };
  });
  const cellAt = (value: number, low: number): number =>
    Math.max(0, Math.min(cells - 1, Math.floor((value - low) / spacing)));
  const chunkAt = (x: number, y: number): Cell =>
    chunks[
      Math.floor(cellAt(x, world.minX) / edge) + across * Math.floor(cellAt(y, world.minY) / edge)
    ]!;

  // Heights and water share one origin, so that both fit the same unsigned steps.
  const wet =
    typeof source.water === "object" ? source.water.filter((level) => level > DRY) : undefined;
  let lowest = Infinity;
  let highest = -Infinity;
  for (const values of [heights.grid, wet ?? []])
    for (const value of values) {
      lowest = Math.min(lowest, value);
      highest = Math.max(highest, value);
    }
  const heightMin = Math.floor(lowest * 10) / 10;
  if ((highest - heightMin) / HEIGHT_STEP > 65_000) throw new Error("the relief is too high");
  const stepsAt = (value: number): number => Math.round((value - heightMin) / HEIGHT_STEP);

  for (const [model, { placements }] of source.models.entries())
    for (let at = 0; at < placements.length; at += PLACEMENT) {
      const { placed } = chunkAt(placements[at + 9]! / 100, placements[at + 10]! / 100);
      const list = placed.get(model) ?? [];
      placed.set(model, list);
      for (let part = 0; part < PLACEMENT; part++) list.push(placements[at + part]!);
      highest = Math.max(highest, placements[at + 11]! / 100);
    }
  for (const [at, cell] of patches.cells.entries())
    chunkAt(
      world.minX + ((cell % cells) + 0.5) * spacing,
      world.minY + (Math.floor(cell / cells) + 0.5) * spacing,
    ).patches.push(at);
  for (const tree of source.trees) chunkAt(tree.x, tree.y).trees.push(tree);

  const numbers = new Map<number, number>();
  const libraryOf = new Map<number, number>();
  const libraries: Array<SceneManifest["libraries"][number]> = [];
  const tiers = source.models.map(({ tier }) =>
    options.splitDetails && (tier === 1 || tier === 2) ? tier : 0,
  );
  for (const tier of new Set(tiers))
    for (const group of modelLibraries(source.models, chunks, tiers, tier)) {
      const first = numbers.size;
      for (const model of group) {
        numbers.set(model, numbers.size);
        libraryOf.set(model, libraries.length);
      }
      const originals = group.map((model) => source.models[model]!);
      const file = pack("models", librarySections(originals));
      const bytes = files.get(file)!.length;
      let preview: string | undefined;
      // Keep small libraries in one request and avoid duplicating close-up props.
      if (options.overviewModels && tier === 0 && bytes >= 8192) {
        const models = originals.map((model) => overviewModel(model, source.waterSlot));
        const compact = writeContainer(librarySections(models), options.gzip);
        if (compact.length < bytes * 0.7) preview = add("distant", "bin", compact);
      }
      libraries.push({ file, first, count: group.length, ...(preview && { preview }) });
    }

  const details: Array<NonNullable<SceneManifest["details"]>[number]> = [];
  const line = (patches.split + 1) ** 2;
  const listed = chunks
    .filter(({ placed, patches: cut, trees }) => placed.size + cut.length + trees.length > 0)
    .map((chunk) => {
      const models = [...chunk.placed].toSorted(
        ([one], [other]) => numbers.get(one)! - numbers.get(other)!,
      );
      const [west, south] = chunk.box;
      const originX = world.minX + west * spacing;
      const originY = world.minY + south * spacing;
      const id = `${chunk.key % across}-${Math.floor(chunk.key / across)}`;
      const bounds = {
        cells: chunk.box,
        ...(options.range === undefined ? {} : { range: options.range }),
      };
      const layer = (tier: number) => {
        const groups = models.filter(([model]) => tiers[model] === tier);
        const sections: Record<string, Section> = {};
        if (groups.length > 0) {
          sections["groups"] = {
            type: "u32",
            data: Uint32Array.from(
              groups.flatMap(([model, list]) => [numbers.get(model)!, list.length / PLACEMENT]),
            ),
          };
          sections["placements"] = {
            type: "i32",
            data: joined(
              groups.map(([, list]) => Int32Array.from(list)),
              (length) => new Int32Array(length),
            ),
          };
        }
        return {
          sections,
          libraries: [...new Set(groups.map(([model]) => libraryOf.get(model)!))],
        };
      };
      if (options.splitDetails)
        for (const tier of [1, 2] as const) {
          const detail = layer(tier);
          if (detail.libraries.length)
            details.push({
              ...bounds,
              id: `${id}-${tier}`,
              tier,
              file: pack("detail", detail.sections),
              libraries: detail.libraries,
            });
        }
      const { sections, libraries } = layer(0);
      if (chunk.patches.length > 0) {
        sections["patchCells"] = {
          type: "u32",
          data: Uint32Array.from(chunk.patches, (at) => patches.cells[at]!),
        };
        sections["patchHeights"] = {
          type: "i16",
          data: joined(
            chunk.patches.map((at) => patches.heights.subarray(at * line, (at + 1) * line)),
            (length) => new Int16Array(length),
          ),
        };
      }
      const { trees } = chunk;
      if (trees.length > 0) {
        const offset = (value: number, origin: number): number =>
          Math.max(0, Math.round((value - origin) * TREE_UNITS));
        sections["treeKind"] = { type: "u8", data: Uint8Array.from(trees, ({ kind }) => kind) };
        sections["treeX"] = {
          type: "u16",
          data: Uint16Array.from(trees, ({ x }) => offset(x, originX)),
        };
        sections["treeY"] = {
          type: "u16",
          data: Uint16Array.from(trees, ({ y }) => offset(y, originY)),
        };
        sections["treeHeight"] = {
          type: "u8",
          data: Uint8Array.from(trees, ({ height }) => height),
        };
      }
      return {
        id,
        ...bounds,
        file: pack("chunk", sections),
        libraries,
      };
    });

  const steps = Uint16Array.from(heights.grid, stepsAt);
  const overview: Record<string, Section> = {
    heights: {
      type: "u16",
      data: steps.map((step, at) => (at % side === 0 ? step : step - steps[at - 1]!)),
    },
    roads: { type: "u8", data: source.roads },
    cover: { type: "u8", data: source.cover },
  };
  if (source.openings?.length) overview["openings"] = { type: "i16", data: source.openings };
  if (source.underground)
    overview["underground"] = {
      type: "u8",
      data: new TextEncoder().encode(pack("underground", source.underground)),
    };
  if (source.waterSlot !== undefined) {
    if (!Number.isInteger(source.waterSlot) || source.waterSlot < 0 || source.waterSlot >= 16384)
      throw new Error("Invalid water material");
    overview["waterSlot"] = { type: "u16", data: Uint16Array.of(source.waterSlot) };
  }
  if (source.atmosphere) {
    if (source.atmosphere.length !== 256 * 256 * 4) throw new Error("Invalid atmosphere grid");
    overview["atmosphere"] = { type: "u8", data: source.atmosphere };
  }
  if (typeof source.water === "object")
    overview["water"] = {
      type: "u16",
      data: Uint16Array.from(source.water, (level) => (level > DRY ? stepsAt(level) + 1 : 0)),
    };

  const sheet = (name: string, { size, images }: SheetSource) => ({
    size,
    count: images.length,
    files: groupsOf([...images.entries()], ([, { length }]) => length, SHEET_BYTES).map((group) =>
      pack(
        name,
        Object.fromEntries(
          group.map(([layer, data]) => [String(layer), { type: "u8", data, gzip: false }]),
        ),
      ),
    ),
  });
  const forest = Object.fromEntries(
    source.species.flatMap(({ near, mid, leaf }, at): Array<[string, Section]> => [
      [`${at}.near.vertices`, { type: "u16", data: near.vertices }],
      [`${at}.near.indices`, { type: "u16", data: near.indices }],
      [`${at}.mid.vertices`, { type: "u16", data: mid.vertices }],
      [`${at}.mid.indices`, { type: "u16", data: mid.indices }],
      [`${at}.leaf`, { type: "u8", data: leaf, gzip: false }],
    ]),
  );
  // Decoding what is about to be written keeps the packer from making a pack the app refuses.
  const manifest = decodeScene({
    version: 1,
    region: source.region,
    world,
    relief: { min: lowest, max: highest },
    overview: {
      file: pack("overview", overview),
      cells,
      heightMin,
      heightStep: HEIGHT_STEP,
      roads: Math.sqrt(source.roads.length),
      cover: Math.sqrt(source.cover.length),
    },
    patches: { split: patches.split, step: patches.step },
    ...(source.water === undefined
      ? {}
      : { water: typeof source.water === "number" ? { level: source.water } : { grid: true } }),
    ground: add("ground", "webp", source.ground),
    surfaces: add("surfaces", "webp", source.surfaces),
    materials: {
      roof: sheet("roof", source.sheets.roof),
      facade: sheet("facade", source.sheets.facade),
      prop: sheet("prop", source.sheets.prop),
      roofTint: source.roofTint,
      ...(source.roofUnderlay === undefined ? {} : { roofUnderlay: source.roofUnderlay }),
    },
    libraries,
    ...(source.species.length === 0
      ? {}
      : {
          trees: {
            file: pack("trees", forest),
            species: source.species.map(({ name, height, span, step }) => ({
              name,
              height,
              span,
              step,
            })),
          },
        }),
    chunks: listed,
    ...(details.length ? { details } : {}),
  });
  const bytes = new TextEncoder().encode(JSON.stringify(manifest));
  return { manifest: add("scene", "json", bytes), files };
}
