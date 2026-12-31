import type { SceneChunk, SceneManifest } from "../data/scene-schema.ts";
import { type Pack, PackError } from "./pack.ts";

type TerrainManifest = Pick<SceneManifest, "world" | "overview" | "patches" | "water">;

export interface Mesh {
  // x, y, z and the water level at the point.
  readonly points: Float32Array;
  readonly normals: Int8Array;
}
export interface PatchMesh extends Mesh {
  readonly indices: Uint32Array;
}

export interface GroundTile {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly start: number;
  readonly count: number;
}

interface Patches {
  // The first vertex of each refined cell of the chunk, or -1.
  readonly starts: Int32Array;
  readonly heights: Float32Array;
  readonly mouths: ReadonlyMap<number, Float32Array>;
}

// Only squares touched by the game's cutout mask need this finer grid.
const CUT = 12;
const CUT_LINE = CUT + 1;

function openingMasks(overview: Pack, width: number): Map<number, Float32Array> {
  const masks = new Map<number, Float32Array>();
  if (!overview.has("openings")) return masks;
  const data = overview.read("openings", "i16");
  if (data.length % 3) throw new PackError("a cut entrance mask");
  for (let at = 0; at < data.length; at += 3) {
    const x = data[at]!;
    const y = data[at + 1]!;
    if (x < 0 || y < 0 || x >= width * CUT || y >= width * CUT)
      throw new PackError("an entrance outside the terrain");
    for (let j = Math.max(0, Math.floor((y - 1) / CUT)); j <= Math.floor(y / CUT); j++)
      for (let i = Math.max(0, Math.floor((x - 1) / CUT)); i <= Math.floor(x / CUT); i++) {
        const key = j * width + i;
        let mask = masks.get(key);
        if (!mask) {
          mask = new Float32Array(CUT_LINE ** 2).fill(Infinity);
          masks.set(key, mask);
        }
        mask[(y - j * CUT) * CUT_LINE + x - i * CUT] = data[at + 2]! / 10;
      }
  }
  return masks;
}

// Far under any ground, so a point without water never reads as wet.
export const DRY = -1e5;
export const POINT = 4;

const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

export class Terrain {
  readonly cells: number;
  readonly side: number;
  readonly spacing: number;
  readonly waterSlot: number | undefined;
  readonly underground: string | undefined;
  readonly #heights: Float32Array;
  readonly #levels: Float32Array | undefined;
  readonly #level: number;
  readonly #manifest: TerrainManifest;
  readonly #loaded = new Map<SceneChunk, Patches>();
  readonly #chunkAt: Int32Array;
  readonly #chunks: ReadonlyArray<SceneChunk>;
  readonly #openings: ReadonlyMap<number, Float32Array>;

  constructor(manifest: TerrainManifest, chunks: ReadonlyArray<SceneChunk>, overview: Pack) {
    const { cells, heightMin, heightStep } = manifest.overview;
    this.#manifest = manifest;
    this.#chunks = chunks;
    this.cells = cells;
    this.#openings = openingMasks(overview, cells * manifest.patches.split);
    if (overview.has("underground")) {
      const file = new TextDecoder().decode(overview.read("underground", "u8"));
      if (!/^underground\.[a-f0-9]{16}\.bin$/u.test(file)) throw new PackError("invalid cave file");
      this.underground = file;
    }
    this.side = cells + 1;
    this.spacing = manifest.world.size / cells;
    const stored = overview.read("heights", "u16");
    if (stored.length !== this.side ** 2) throw new PackError("a height grid of another size");
    for (let at = 0; at < stored.length; at++)
      if (at % this.side !== 0) stored[at] = stored[at]! + stored[at - 1]!;
    this.#heights = new Float32Array(stored.length);
    for (let i = 0; i < stored.length; i++) this.#heights[i] = heightMin + stored[i]! * heightStep;
    this.waterSlot = overview.has("waterSlot") ? overview.read("waterSlot", "u16")[0] : undefined;
    const { water } = manifest;
    this.#level = water !== undefined && "level" in water ? water.level : DRY;
    if (water !== undefined && "grid" in water) {
      const grid = overview.read("water", "u16");
      if (grid.length !== this.side ** 2) throw new PackError("a water grid of another size");
      this.#levels = new Float32Array(grid.length);
      for (let i = 0; i < grid.length; i++) {
        const value = grid[i]!;
        this.#levels[i] = value === 0 ? DRY : heightMin + (value - 1) * heightStep;
      }
    }
    this.#chunkAt = new Int32Array(cells ** 2).fill(-1);
    for (const [at, { id, cells: box }] of chunks.entries()) {
      const [west, south, east, north] = box;
      if (east > cells || north > cells || west >= east || south >= north)
        throw new PackError(`chunk ${id} lies off the grid`);
      for (let y = south; y < north; y++)
        for (let x = west; x < east; x++) {
          if (this.#chunkAt[x + y * cells] !== -1) throw new PackError(`chunk ${id} overlaps`);
          this.#chunkAt[x + y * cells] = at;
        }
    }
  }

  readonly ground = (x: number, y: number): number => {
    const { minX, minY } = this.#manifest.world;
    const { cells, side } = this;
    const a = clamp((x - minX) / this.spacing, 0, cells - 0.001);
    const b = clamp((y - minY) / this.spacing, 0, cells - 0.001);
    const column = Math.floor(a);
    const row = Math.floor(b);
    const u = a - column;
    const v = b - row;
    const chunk = this.#chunks[this.#chunkAt[column + row * cells]!];
    const patches = chunk === undefined ? undefined : this.#loaded.get(chunk);
    if (chunk !== undefined && patches !== undefined) {
      const [west, south, east] = chunk.cells;
      const start = patches.starts[column - west + (row - south) * (east - west)]!;
      if (start >= 0) {
        const { split } = this.#manifest.patches;
        if (patches.mouths.size) {
          const i = Math.floor(u * split);
          const j = Math.floor(v * split);
          const mouth = patches.mouths.get((row * split + j) * cells * split + column * split + i);
          if (mouth)
            return sampleMesh(mouth, 0, CUT_LINE, (u * split - i) * CUT, (v * split - j) * CUT);
        }
        return sampleMesh(patches.heights, start, split + 1, u * split, v * split);
      }
    }
    return within(this.#heights, column + row * side, side, u, v);
  };

  // The water level over a point, or DRY.
  readonly level = (x: number, y: number): number => {
    const levels = this.#levels;
    if (levels === undefined) return this.#level;
    const { minX, minY } = this.#manifest.world;
    const u = clamp((x - minX) / this.spacing, 0, this.cells);
    const v = clamp((y - minY) / this.spacing, 0, this.cells);
    const column = Math.min(Math.floor(u), this.cells - 1);
    const row = Math.min(Math.floor(v), this.cells - 1);
    const at = column + row * this.side;
    // The water mesh omits a cell if any of its corners is dry.
    if (
      levels[at] === DRY ||
      levels[at + 1] === DRY ||
      levels[at + this.side] === DRY ||
      levels[at + this.side + 1] === DRY
    )
      return DRY;
    return within(levels, at, this.side, u - column, v - row);
  };

  // What the camera and the pins stand on.
  readonly surface = (x: number, y: number): number =>
    Math.max(this.ground(x, y), this.level(x, y));

  #normals(points: Float32Array, reach: number, shared: Uint32Array): Int8Array {
    const normals = new Int8Array((points.length / POINT) * 4);
    const packed = new Uint32Array(normals.buffer);
    for (let at = 0; at < points.length; at += POINT) {
      const other = shared[at / POINT];
      if (other) {
        packed[at / POINT] = packed[other]!;
        continue;
      }
      const x = points[at]!;
      const y = points[at + 1]!;
      const u = this.ground(x - reach, y) - this.ground(x + reach, y);
      const v = this.ground(x, y - reach) - this.ground(x, y + reach);
      const scale = 127 / Math.sqrt(u * u + v * v + 4 * reach * reach);
      normals[at] = u * scale;
      normals[at + 1] = v * scale;
      normals[at + 2] = 2 * reach * scale;
    }
    return normals;
  }

  base(): Mesh {
    const { minX, minY } = this.#manifest.world;
    const points = new Float32Array(POINT * this.side ** 2);
    for (let row = 0; row < this.side; row++)
      for (let column = 0; column < this.side; column++) {
        const at = column + row * this.side;
        const x = minX + column * this.spacing;
        const y = minY + row * this.spacing;
        points[POINT * at] = x;
        points[POINT * at + 1] = y;
        points[POINT * at + 2] = this.#heights[at]!;
        points[POINT * at + 3] = this.#levels === undefined ? this.#level : this.#levels[at]!;
      }
    // At a grid vertex both half-samples interpolate along the same axes, so the reach cancels.
    const normals = new Int8Array(points.length);
    const heights = this.#heights;
    const rise = 2 * this.spacing;
    for (let row = 0; row < this.side; row++)
      for (let col = 0; col < this.side; col++) {
        const at = row * this.side + col;
        const u = heights[col ? at - 1 : at]! - heights[col < this.cells ? at + 1 : at]!;
        const v =
          heights[row ? at - this.side : at]! - heights[row < this.cells ? at + this.side : at]!;
        const scale = 127 / Math.sqrt(u * u + v * v + rise * rise);
        normals[POINT * at] = u * scale;
        normals[POINT * at + 1] = v * scale;
        normals[POINT * at + 2] = rise * scale;
      }
    return { points, normals };
  }

  // Corners of the coarse cells of a chunk, without those its patches replace, or of every cell
  // outside the chunks.
  coarse(chunk: SceneChunk | undefined) {
    const { cells, side } = this;
    const [west, south, east, north] = chunk?.cells ?? [0, 0, cells, cells];
    const starts = chunk === undefined ? undefined : this.#loaded.get(chunk)?.starts;
    // Allocate once for the unrefined grid. Growing a JS array here copies millions of indices.
    let squares = (east - west) * (north - south);
    if (!chunk)
      for (const {
        cells: [x0, y0, x1, y1],
      } of this.#chunks)
        squares -= (x1 - x0) * (y1 - y0);
    const corners = new Uint32Array(6 * squares);
    let cursor = 0;
    // Emit contiguous tiles directly so the renderer can cull without sorting the whole grid.
    const tile = 64;
    const edge = tile * this.spacing;
    const { minX, minY } = this.#manifest.world;
    const tiles: GroundTile[] = [];
    const heights = this.#heights;
    for (let y = south - (south % tile); y < north; y += tile)
      for (let x = west - (west % tile); x < east; x += tile) {
        const start = cursor;
        let low = Infinity;
        let high = -Infinity;
        const right = Math.min(east, x + tile);
        const top = Math.min(north, y + tile);
        for (let row = Math.max(south, y); row < top; row++)
          for (let column = Math.max(west, x); column < right; column++) {
            if (chunk === undefined && this.#chunkAt[column + row * cells] !== -1) continue;
            if ((starts?.[column - west + (row - south) * (east - west)] ?? -1) >= 0) continue;
            const at = column + row * side;
            corners[cursor++] = at;
            corners[cursor++] = at + 1;
            corners[cursor++] = at + side + 1;
            corners[cursor++] = at;
            corners[cursor++] = at + side + 1;
            corners[cursor++] = at + side;
            const a = heights[at]!,
              b = heights[at + 1]!,
              c = heights[at + side]!,
              d = heights[at + side + 1]!;
            low = Math.min(low, a, b, c, d);
            high = Math.max(high, a, b, c, d);
          }
        if (cursor === start) continue;
        const z = (high + low) / 2;
        tiles.push({
          x: minX + x * this.spacing + edge / 2,
          y: minY + y * this.spacing + edge / 2,
          z,
          radius: Math.hypot(edge / 2, edge / 2, high - z) + this.spacing,
          start,
          count: cursor - start,
        });
      }
    return { indices: corners.subarray(0, cursor), tiles };
  }

  unload(chunk: SceneChunk): void {
    this.#loaded.delete(chunk);
  }

  // Adds a chunk's finer ground. Refined cells keep straight edges beside coarse cells and at the
  // chunk's border, so no crack opens whichever neighbour is loaded.
  load(chunk: SceneChunk, pack: Pack): PatchMesh {
    const { split, step } = this.#manifest.patches;
    const { cells, side, spacing } = this;
    const { minX, minY } = this.#manifest.world;
    const line = split + 1;
    const [west, south, east, north] = chunk.cells;
    const width = east - west;
    const refined = pack.has("patchCells") ? pack.read("patchCells", "u32") : new Uint32Array();
    const offsets = pack.has("patchHeights") ? pack.read("patchHeights", "i16") : new Int16Array();
    if (offsets.length !== refined.length * line ** 2) throw new PackError("a cut terrain patch");
    const starts = new Int32Array(width * (north - south)).fill(-1);
    const slot = (column: number, row: number): number =>
      column < west || row < south || column >= east || row >= north
        ? -1
        : starts[column - west + (row - south) * width]!;
    for (const [at, cell] of refined.entries()) {
      const column = cell % cells;
      const row = Math.floor(cell / cells);
      if (column < west || row < south || column >= east || row >= north)
        throw new PackError(`cell ${cell} lies outside chunk ${chunk.id}`);
      starts[column - west + (row - south) * width] = at * line ** 2;
    }
    const heights = new Float32Array(offsets.length);
    const mouths = new Map<number, Float32Array>();
    const more: number[] = [];
    const shaded: number[] = [];
    const points = new Float32Array(POINT * offsets.length);
    const shared = new Uint32Array(offsets.length);
    const corners: Array<number> = [];
    const coarse = this.#heights;
    for (const [at, cell] of refined.entries()) {
      const column = cell % cells;
      const row = Math.floor(cell / cells);
      const corner = column + row * side;
      const below = slot(column, row - 1);
      const left = slot(column - 1, row);
      const straight = {
        south: below < 0,
        north: slot(column, row + 1) < 0,
        west: left < 0,
        east: slot(column + 1, row) < 0,
      };
      for (let j = 0; j <= split; j++)
        for (let k = 0; k <= split; k++) {
          const vertex = at * line ** 2 + j * line + k;
          // Shared edges have identical sampling positions. Reuse the earlier normal and water level.
          if (k === 0 && left >= 0 && left < vertex) shared[vertex] = left + j * line + split;
          else if (j === 0 && below >= 0 && below < vertex)
            shared[vertex] = below + split * line + k;
          const flat =
            (j === 0 && straight.south) ||
            (j === split && straight.north) ||
            (k === 0 && straight.west) ||
            (k === split && straight.east) ||
            (j % split === 0 && k % split === 0);
          heights[vertex] = flat
            ? within(coarse, corner, side, k / split, j / split)
            : coarse[corner]! + offsets[vertex]! * step;
          const x = minX + (column + k / split) * spacing;
          const y = minY + (row + j / split) * spacing;
          points[POINT * vertex] = x;
          points[POINT * vertex + 1] = y;
          points[POINT * vertex + 2] = heights[vertex];
          const other = shared[vertex];
          points[POINT * vertex + 3] = other ? points[POINT * other + 3]! : this.level(x, y);
        }
      for (let j = 0; j < split; j++)
        for (let k = 0; k < split; k++) {
          const vertex = at * line ** 2 + j * line + k;
          const key = (row * split + j) * cells * split + column * split + k;
          const mask = this.#openings.get(key);
          if (!mask) {
            pushSquare(corners, vertex, line);
            continue;
          }
          const grid = new Float32Array(mask.length);
          mouths.set(key, grid);
          for (let b = 0; b <= CUT; b++)
            for (let a = 0; a <= CUT; a++) {
              const local = b * CUT_LINE + a;
              const index = offsets.length + more.length / POINT;
              const x = minX + (column + (k + a / CUT) / split) * spacing;
              const y = minY + (row + (j + b / CUT) / split) * spacing;
              const z = within(heights, vertex, line, a / CUT, b / CUT);
              const h = Math.min(z, mask[local]!);
              grid[local] = h;
              more.push(x, y, h, this.level(x, y));
              if (h < z) shaded.push(index);
              if (a < CUT && b < CUT) pushSquare(corners, index, CUT_LINE);
            }
        }
    }
    this.#loaded.set(chunk, { starts, heights, mouths });
    const mesh = more.length ? new Float32Array(points.length + more.length) : points;
    if (more.length) {
      mesh.set(points);
      mesh.set(more, points.length);
    }
    const normals = this.#normals(mesh, this.spacing * 0.384, shared);
    for (const index of shaded) normals[4 * index + 3] = 127;
    return {
      points: mesh,
      normals,
      indices: Uint32Array.from(corners),
    };
  }

  // A uniform sea needs just one square. Variable water follows the sampled shore.
  water(): { readonly points: Float32Array; readonly indices: Uint32Array } | undefined {
    const { minX, minY, size } = this.#manifest.world;
    const levels = this.#levels;
    if (levels === undefined) {
      if (this.#level === DRY) return undefined;
      const z = this.#level;
      const edge = [minX, minY, minX + size, minY + size] as const;
      return {
        points: Float32Array.of(
          ...[edge[0], edge[1], z, z],
          ...[edge[2], edge[1], z, z],
          ...[edge[2], edge[3], z, z],
          ...[edge[0], edge[3], z, z],
        ),
        indices: Uint32Array.of(0, 1, 2, 0, 2, 3),
      };
    }
    const vertices = new Map<number, number>();
    const points: Array<number> = [];
    const corners: Array<number> = [];
    const vertex = (at: number): number => {
      const known = vertices.get(at);
      if (known !== undefined) return known;
      const next = vertices.size;
      vertices.set(at, next);
      const z = levels[at]!;
      points.push(
        minX + (at % this.side) * this.spacing,
        minY + Math.floor(at / this.side) * this.spacing,
        z,
        z,
      );
      return next;
    };
    waterRuns(levels, this.side, (left, right) => {
      const a = vertex(left);
      const b = vertex(right);
      const c = vertex(right + this.side);
      const d = vertex(left + this.side);
      corners.push(a, b, c, a, c, d);
    });
    return corners.length === 0
      ? undefined
      : { points: Float32Array.from(points), indices: Uint32Array.from(corners) };
  }

  get depthSplit(): number {
    const split = this.#manifest.patches.split;
    return this.cells * split < 4096 ? split : 1;
  }

  // Encode the same diagonals as the terrain. The coarse grid can miss a whole river channel.
  depths(chunk?: SceneChunk): Uint8Array {
    const [west, south, east, north] = chunk?.cells ?? [0, 0, this.cells, this.cells];
    const split = this.depthSplit;
    const width = (east - west) * split + 1;
    const result = new Uint8Array(width * ((north - south) * split + 1));
    const fine = chunk === undefined ? undefined : this.#loaded.get(chunk);
    for (let j = south; j < north; j++)
      for (let i = west; i < east; i++) {
        const at = j * this.side + i;
        const start = fine?.starts[(j - south) * (east - west) + i - west] ?? -1;
        // A shared edge belongs to the next cell. Keep the final row and column.
        const rows = j === north - 1 ? split + 1 : split;
        const columns = i === east - 1 ? split + 1 : split;
        const offset = (j - south) * split * width + (i - west) * split;
        const levels = this.#levels;
        if (!fine || start < 0 || split === 1) {
          // Water and terrain share a diagonal. Interpolate their difference once per sample.
          const heights = this.#heights;
          const above = at + this.side;
          const sw = heights[at]! - (levels?.[at] ?? this.#level);
          const se = heights[at + 1]! - (levels?.[at + 1] ?? this.#level);
          const nw = heights[above]! - (levels?.[above] ?? this.#level);
          const ne = heights[above + 1]! - (levels?.[above + 1] ?? this.#level);
          if (Math.min(sw, se, nw, ne) >= 5) continue;
          for (let y = 0; y < rows; y++) {
            const v = y / split;
            const row = offset + y * width;
            for (let x = 0; x < columns; x++) {
              const u = x / split;
              const difference =
                x >= y
                  ? (1 - u) * sw + (u - v) * se + v * ne
                  : (1 - v) * sw + (v - u) * nw + u * ne;
              result[row + x] = clamp(Math.round(85 - difference * 17), 0, 255);
            }
          }
          continue;
        }
        for (let y = 0; y < rows; y++)
          for (let x = 0; x < columns; x++) {
            const level =
              levels === undefined
                ? this.#level
                : within(levels, at, this.side, x / split, y / split);
            const height = fine.heights[start + y * (split + 1) + x]!;
            result[offset + y * width + x] = clamp(Math.round(85 - (height - level) * 17), 0, 255);
          }
      }
    return result;
  }
}

// Merge level sea along each row. Keep each sloping cell's original diagonal for rivers.
export function waterRuns(
  levels: Float32Array,
  side: number,
  emit: (left: number, right: number) => void,
): void {
  for (let row = 0; row < side - 1; row++) {
    const end = (row + 1) * side - 1;
    for (let at = row * side; at < end;) {
      const z = levels[at]!;
      let right = at + 1;
      if (
        z !== DRY &&
        levels[at + side] !== DRY &&
        levels[right] !== DRY &&
        levels[right + side] !== DRY
      ) {
        if (levels[at + side] === z && levels[right] === z && levels[right + side] === z) {
          while (right < end && levels[right + 1] === z && levels[right + 1 + side] === z) right++;
        }
        emit(at, right);
      }
      at = right;
    }
  }
}

function pushSquare(corners: Array<number>, at: number, line: number): void {
  corners.push(at, at + 1, at + line + 1, at, at + line + 1, at + line);
}

// Follow the same diagonal as pushSquare. Bilinear heights can put pins above steep faces.
function within(heights: Float32Array, at: number, line: number, a: number, b: number): number {
  const sw = heights[at]!;
  const ne = heights[at + line + 1]!;
  return a >= b
    ? (1 - a) * sw + (a - b) * heights[at + 1]! + b * ne
    : (1 - b) * sw + (b - a) * heights[at + line]! + a * ne;
}

function sampleMesh(
  heights: Float32Array,
  start: number,
  line: number,
  u: number,
  v: number,
): number {
  const column = Math.floor(u);
  const row = Math.floor(v);
  return within(heights, start + column + row * line, line, u - column, v - row);
}
