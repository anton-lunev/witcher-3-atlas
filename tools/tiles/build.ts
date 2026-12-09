import { mkdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { Schema } from "effect";
import sharp from "sharp";
import { TileLayer, type TileLevel } from "../../src/data/schema.ts";
import { CorruptInput } from "../extract/errors.ts";
import type { DecodedTexture } from "../extract/textures.ts";
import { contentHash, directoryHash } from "../hash.ts";
import type { LayerPlan, PlannedTile } from "./calibration.ts";
import { assemble, isTransparent, reduce } from "./downsample.ts";

/** The WebP quality of a lossy tile. */
export const TILE_QUALITY = 90;

/** A layer's plan and the decoder of its textures. */
export interface TileSource {
  readonly plan: LayerPlan;
  decode(path: string): DecodedTexture;
}

/** A written layer and what went into it. */
export interface BuiltLayer {
  /** `undefined` when no tile was written. */
  readonly layer: Extract<TileLayer, { readonly _tag: "Available" }> | undefined;
  /** Planned tiles written. */
  readonly sourceTiles: number;
  /** Planned tiles skipped because every pixel is transparent. */
  readonly transparentTiles: number;
  /** Tiles of the levels built by halving. */
  readonly overviewTiles: number;
  /** The size of every written file together. */
  readonly bytes: number;
  /** `"webp q90"` or `"webp lossless"`. */
  readonly setting: string;
}

interface Cell {
  readonly x: number;
  readonly y: number;
}

/** A tile of a level built by halving: its cell and the reduced tiles below it, north-west, north-east, south-west, south-east. */
interface Parent {
  readonly cell: Cell;
  readonly quarters: [
    Uint8Array | undefined,
    Uint8Array | undefined,
    Uint8Array | undefined,
    Uint8Array | undefined,
  ];
}

const keyOf = (x: number, y: number): string => `${x},${y}`;

/**
 * How many tiles are in flight at a time: the size of libuv's thread pool,
 * `UV_THREADPOOL_SIZE` or its default of 4. sharp encodes on that pool, so a
 * larger number would only keep more decoded tiles waiting for a thread. Read
 * when a layer is built, because the command sets the variable in its body.
 */
function tilesInFlight(): number {
  const size = Number(process.env.UV_THREADPOOL_SIZE);
  return Number.isInteger(size) && size > 0 ? size : 4;
}

/**
 * Runs `run` on each of `items`, `limit` at a time. After a failure no new
 * item starts; the first failure is thrown once the running ones end, so
 * nothing is still writing when the caller sees it.
 */
async function forEachLimited<T>(
  items: ReadonlyArray<T>,
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  let failure: { readonly error: unknown } | undefined;
  const worker = async (): Promise<void> => {
    while (failure === undefined && next < items.length) {
      const item = items[next]!;
      next++;
      try {
        await run(item);
      } catch (error) {
        failure ??= { error };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  if (failure !== undefined) {
    throw failure.error;
  }
}

/**
 * The range of a level: the bounding box of its written tiles and the cells
 * inside it without a file, sorted by `x`, then `y`. A level without any tile
 * has the empty box from 0 to -1.
 */
function levelOf(z: number, cells: ReadonlyArray<Cell>): typeof TileLevel.Encoded {
  if (cells.length === 0) {
    return { z, minX: 0, maxX: -1, minY: 0, maxY: -1, absent: [] };
  }
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const { x, y } of cells) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const present = new Set(cells.map(({ x, y }) => keyOf(x, y)));
  const absent: Array<Cell> = [];
  for (let x = minX; x <= maxX; x++) {
    for (let y = minY; y <= maxY; y++) {
      if (!present.has(keyOf(x, y))) {
        absent.push({ x, y });
      }
    }
  }
  return { z, minX, maxX, minY, maxY, absent };
}

/**
 * Writes the tiles of `source.plan` as WebP to
 * `<regionDir>/tiles/<kind>-<hash>/<z>/<x>/<y>.webp`, `<hash>` being the
 * `directoryHash` of the files. A level with planned tiles is written from
 * them; a level without is built by halving the level below. A transparent
 * tile is not written. Throws `CorruptInput` naming the texture when a tile
 * is not `plan.tileSize` pixels square.
 */
export async function buildTileLayer(
  source: TileSource,
  regionDir: string,
  options?: { readonly lossless?: boolean },
): Promise<BuiltLayer> {
  const { plan } = source;
  const size = plan.tileSize;
  const lossless = options?.lossless === true;
  const setting = lossless ? "webp lossless" : `webp q${TILE_QUALITY}`;
  const webp = lossless ? { lossless: true } : { quality: TILE_QUALITY };
  const limit = tilesInFlight();
  const tilesDir = join(regionDir, "tiles");
  const temporary = join(tilesDir, `${plan.kind}.tmp`);
  // Left by an earlier run that failed.
  rmSync(temporary, { recursive: true, force: true });

  const planned = plan.resolutions.map(() => new Array<PlannedTile>());
  for (const tile of plan.tiles) {
    planned[tile.z]!.push(tile);
  }
  const written = plan.resolutions.map(() => new Array<Cell>());
  const members: Array<{ readonly path: string; readonly hash: string }> = [];
  let sourceTiles = 0;
  let transparentTiles = 0;
  let overviewTiles = 0;
  let bytes = 0;
  // The tiles of one column share a directory, so each is made once.
  const madeDirs = new Set<string>();

  const encode = async (z: number, cell: Cell, rgba: Uint8Array): Promise<void> => {
    const encoded = await sharp(rgba, { raw: { width: size, height: size, channels: 4 } })
      .webp(webp)
      .toBuffer();
    const path = `${z}/${cell.x}/${cell.y}.webp`;
    const file = join(temporary, path);
    const dir = dirname(file);
    if (!madeDirs.has(dir)) {
      mkdirSync(dir, { recursive: true });
      madeDirs.add(dir);
    }
    writeFileSync(file, encoded);
    members.push({ path, hash: contentHash(encoded) });
    written[z]!.push({ x: cell.x, y: cell.y });
    bytes += encoded.length;
  };

  // The reduced tiles of the level below the one being written, grouped by the
  // cell of their parent, in the order `assemble` takes them.
  let reduced = new Map<string, Parent>();
  for (let z = plan.resolutions.length - 1; z >= 0; z--) {
    const below = reduced;
    const above = new Map<string, Parent>();
    const aboveIsBuilt = z > 0 && planned[z - 1]!.length === 0;
    const write = async (cell: Cell, rgba: Uint8Array): Promise<void> => {
      if (aboveIsBuilt) {
        const key = keyOf(cell.x >> 1, cell.y >> 1);
        const parent = above.get(key) ?? {
          cell: { x: cell.x >> 1, y: cell.y >> 1 },
          quarters: [undefined, undefined, undefined, undefined],
        };
        parent.quarters[(cell.x & 1) + 2 * (cell.y & 1)] = reduce(rgba, size);
        above.set(key, parent);
      }
      await encode(z, cell, rgba);
    };
    const tiles = planned[z]!;
    if (tiles.length > 0) {
      await forEachLimited(tiles, limit, async (tile) => {
        const { width, height, rgba } = source.decode(tile.path);
        if (width !== size || height !== size) {
          throw new CorruptInput({
            file: tile.path,
            offset: 0,
            reason: `the tile is ${width} × ${height} pixels where the layer's tiles are ${size} × ${size}`,
          });
        }
        if (isTransparent(rgba)) {
          transparentTiles++;
          return;
        }
        await write(tile, rgba);
        sourceTiles++;
      });
    } else {
      // At the finest level `below` is empty, so nothing is built.
      await forEachLimited([...below.keys()], limit, async (key) => {
        const { cell, quarters } = below.get(key)!;
        // Each parent is assembled once, so its quarters are released here.
        below.delete(key);
        const rgba = assemble(quarters, size);
        // Transparent even when a quarter is not: four alphas that add up to 1 reduce to 0.
        if (rgba === undefined || isTransparent(rgba)) {
          return;
        }
        await write(cell, rgba);
        overviewTiles++;
      });
    }
    reduced = above;
  }

  const counts = { sourceTiles, transparentTiles, overviewTiles, bytes, setting };
  if (members.length === 0) {
    return { layer: undefined, ...counts };
  }
  const name = `${plan.kind}-${directoryHash(members)}`;
  const target = join(tilesDir, name);
  // A directory of the same name holds the same files, from an earlier run.
  rmSync(target, { recursive: true, force: true });
  renameSync(temporary, target);
  const layer = Schema.decodeSync(TileLayer.cases.Available)({
    _tag: "Available",
    kind: plan.kind,
    urlTemplate: `tiles/${name}/{z}/{x}/{y}.webp`,
    tileSize: size,
    origin: plan.origin,
    resolutions: plan.resolutions,
    levels: written.map((cells, z) => levelOf(z, cells)),
  });
  return { layer, ...counts };
}
