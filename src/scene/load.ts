import { Cache, Effect, Schedule, Schema } from "effect";
import { fetchJson, type ManifestError } from "../data/atlas-data.ts";
import { type SceneChunk, SceneManifest } from "../data/scene-schema.ts";
import { whenIdle } from "../map/gl/idle.ts";
import type { LoadedChunk, LoadedPart, SceneAssets } from "./assets.ts";
import { eyeOf, type Frame, LENS, type Vector } from "./camera.ts";
import { type Model, readLibrary, readShape } from "./library.ts";
import { closestShadow, shadowSpan, shown } from "./model-range.ts";
import { openPack, type Pack, PackError } from "./pack.ts";
import { CityLibraries } from "./prepare.ts";
import { DRY, Terrain } from "./terrain.ts";

export class SceneLoadError extends Schema.TaggedError<
  SceneLoadError,
  { readonly brand: unique symbol }
>()("SceneLoadError", { url: Schema.String, cause: Schema.Defect() }) {}

const RETRY = { times: 1, schedule: Schedule.spaced("300 millis") } as const;
const DOWNLOADS = 6;

const attempt = <A>(url: string, run: (signal: AbortSignal) => Promise<A>) =>
  Effect.tryPromise({ try: run, catch: (cause) => new SceneLoadError({ url, cause }) });

const download = (url: string, priority: RequestPriority = "auto") =>
  attempt(url, async (signal) => {
    const response = await fetch(url, { signal, priority });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.arrayBuffer();
  }).pipe(Effect.retry(RETRY));

const loadPack = Effect.fnUntraced(function* (url: string, priority: RequestPriority = "auto") {
  const bytes = yield* download(url, priority);
  return yield* attempt(url, () => openPack(bytes));
});

// A restored WebGL context needs the images again. An in-flight bitmap decode cannot be cancelled.
function sceneImages(signal: AbortSignal) {
  const images: ImageBitmap[] = [];
  signal.addEventListener(
    "abort",
    () => {
      for (const image of images) image.close();
      images.length = 0;
    },
    { once: true },
  );
  return (url: string, bytes: Uint8Array | ArrayBuffer) =>
    attempt(url, async () => {
      const image = await createImageBitmap(new Blob([bytes as BlobPart], { type: "image/webp" }), {
        premultiplyAlpha: "none",
        colorSpaceConversion: "none",
      });
      if (signal.aborted) image.close();
      else images.push(image);
      return image;
    });
}

const checked = <A>(url: string, read: () => A) =>
  Effect.try({ try: read, catch: (cause) => new SceneLoadError({ url, cause }) });

export type SceneError = SceneLoadError | ManifestError;

// Only start files that the loader will need even if the camera moves before the artwork arrives.
function openingPacks(
  manifest: SceneManifest,
  at: (file: string) => string,
  center: ReadonlyArray<number> | undefined,
  signal: AbortSignal,
  city: CityLibraries | undefined,
  landscapeFirst: boolean,
): Map<string, Promise<Pack>> {
  const opening = new Map<string, Promise<Pack>>();
  const [x = 0, y = 0] = center ?? [];
  let nearest: SceneChunk | undefined;
  let distance = Infinity;
  for (const chunk of manifest.chunks) {
    if (chunk.range !== undefined) continue;
    const away = chunkDistance(manifest, chunk, [x, y, 0]);
    if (away < distance) {
      nearest = chunk;
      distance = away;
    }
  }
  if (!nearest) return opening;
  const start = (file: string) => {
    const known = opening.get(file);
    if (known) return known;
    const request = Effect.runPromise(loadPack(at(file)), { signal });
    // The loader handles this rejection when it takes the request.
    void request.catch(() => {});
    opening.set(file, request);
    return request;
  };
  void start(nearest.file);
  if (landscapeFirst) return opening;
  for (const index of nearest.libraries) {
    const library = manifest.libraries[index];
    if (!library) continue;
    const pack = start(library.file);
    if (city) void pack.then((data) => city.read(data, library.count)).catch(() => {});
  }
  return opening;
}

export const openScene = Effect.fn("openScene")(function* (
  url: string,
  center: ReadonlyArray<number> | undefined,
  signal: AbortSignal,
  distance = 0,
): Effect.fn.Return<SceneAssets, SceneError> {
  const manifest = yield* fetchJson(url, SceneManifest);
  const base = new URL(url, location.href);
  const at = (file: string) => new URL(file, base).href;
  const decodeImage = sceneImages(signal);
  const loadImage = Effect.fnUntraced(function* (url: string) {
    return yield* decodeImage(url, yield* download(url));
  });
  const materials = Effect.gen(function* () {
    const sheets = yield* Cache.makeWith((file: string) => loadPack(at(file)), {
      capacity: Infinity,
    });
    const sheet = Effect.fnUntraced(function* (kind: "roof" | "facade" | "prop") {
      const { files, count, size } = manifest.materials[kind];
      const packs = yield* Effect.forEach(files, (file) => Cache.get(sheets, file), {
        concurrency: DOWNLOADS,
      });
      const fallback = at(files[0] ?? kind);
      return yield* Effect.forEach(
        Array.from({ length: count }, (_, layer) => layer),
        Effect.fnUntraced(function* (layer) {
          const name = String(layer);
          const where = `${fallback}#${name}`;
          const bytes = yield* checked(where, () => {
            const pack = packs.find((candidate) => candidate.has(name));
            if (pack === undefined) throw new PackError(`no ${kind} texture ${layer}`);
            return pack.read(name, "u8");
          });
          const image = yield* decodeImage(where, bytes);
          return yield* checked(where, () => {
            if (image.width !== size || image.height !== size)
              throw new PackError(`${kind} texture ${layer} is not ${size} px`);
            return image;
          });
        }),
        { concurrency: "unbounded" },
      );
    });
    return yield* Effect.all(
      { roof: sheet("roof"), facade: sheet("facade"), prop: sheet("prop") },
      { concurrency: "unbounded" },
    );
  });
  const forest = Effect.gen(function* () {
    if (manifest.trees === undefined) return [];
    const where = at(manifest.trees.file);
    const pack = yield* loadPack(where);
    return yield* Effect.forEach(
      manifest.trees.species,
      Effect.fnUntraced(function* ({ height, span }, index) {
        const { near, mid, leaf } = yield* checked(where, () => ({
          near: readShape(pack, `${index}.near`),
          mid: readShape(pack, `${index}.mid`),
          leaf: pack.read(`${index}.leaf`, "u8"),
        }));
        return {
          height,
          span,
          near,
          mid,
          leaf: yield* decodeImage(where, leaf),
        };
      }),
      { concurrency: "unbounded" },
    );
  });
  const city = manifest.region === "velen-novigrad" ? new CityLibraries(signal) : undefined;
  const overviewUrl = at(manifest.overview.file);
  // An overview can show the landscape while buildings stream in. A close view opens fully dressed.
  const landscapeFirst = !shown(1, distance) && manifest.chunks.length > 1;
  const [overview, ground, surfaces, sheets, species, opening] = yield* Effect.all(
    [
      loadPack(overviewUrl),
      loadImage(at(manifest.ground)),
      loadImage(at(manifest.surfaces)),
      landscapeFirst ? Effect.succeed({ roof: [], facade: [], prop: [] }) : materials,
      forest,
      Effect.sync(() => openingPacks(manifest, at, center, signal, city, landscapeFirst)),
    ],
    { concurrency: "unbounded" },
  );
  return yield* checked(overviewUrl, () => {
    const side = (name: "roads" | "cover") => {
      const data = overview.read(name, "u8");
      if (data.length !== manifest.overview[name] ** 2) throw new PackError(`${name} is cut`);
      return data;
    };
    const atmosphere = overview.has("atmosphere") ? overview.read("atmosphere", "u8") : undefined;
    if (atmosphere && atmosphere.length !== 256 * 256 * 4)
      throw new PackError("Invalid atmosphere grid");
    return {
      manifest,
      opening,
      ...(city && { city }),
      ...(atmosphere && { atmosphere }),
      terrain: new Terrain(manifest, manifest.chunks, overview),
      roads: side("roads"),
      cover: side("cover"),
      ground,
      surfaces,
      sheets,
      ...(landscapeFirst && {
        loadSheets: Effect.map(materials, (images) => {
          Object.assign(sheets, images);
        }),
      }),
      species,
    };
  });
});

const MOST_FAILURES = 3;
const CHUNK_IDLE = { timeout: 50 };
type Library = ReadonlyArray<Model>;
type StreamChunk = SceneChunk & { readonly tier?: 1 | 2 };

// Test the furthest corner against each side of the view. Leave room for overhangs and a pan.
function inSight({ world, overview, relief }: SceneManifest, frame: Frame, eye: Vector) {
  const spacing = world.size / overview.cells;
  const margin = Math.max(96, frame.distance * 0.15);
  const floor = relief.min - Math.min(spacing, margin);
  const side = (axis: Vector, scale: number) => {
    const x = frame.forward[0] + axis[0] * scale;
    const y = frame.forward[1] + axis[1] * scale;
    const z = frame.forward[2] + axis[2] * scale;
    const offset =
      x * (world.minX - eye[0]) +
      y * (world.minY - eye[1]) +
      z * ((z < 0 ? floor : relief.max + margin) - eye[2]) +
      margin * (Math.abs(x) + Math.abs(y));
    return (box: SceneChunk["cells"]) =>
      offset + spacing * (x * box[x < 0 ? 0 : 2] + y * box[y < 0 ? 1 : 3]) >= 0;
  };
  const across = (LENS * frame.height) / frame.width;
  const left = side(frame.right, across);
  const right = side(frame.right, -across);
  const top = side(frame.up, -LENS);
  const bottom = side(frame.up, LENS);
  return ({ cells }: SceneChunk) => left(cells) && right(cells) && top(cells) && bottom(cells);
}

// Loads and forgets chunks as the camera moves. A library stays while a loaded chunk uses it.
export class ChunkLoader {
  readonly #assets: SceneAssets;
  readonly #chunks: ReadonlyArray<StreamChunk>;
  readonly #base: URL;
  readonly #ranged: boolean;
  readonly #libraryLoads = new AbortController();
  readonly #libraries = new Map<number, Promise<Library>>();
  readonly #previews = new Map<number, Promise<Library>>();
  readonly #nearLibraries = new Set<number>();
  readonly #coarse = new Map<SceneChunk, LoadedPart>();
  readonly #refining = new Set<SceneChunk>();
  #sheetRequest: Promise<void> | undefined;
  readonly #uploadSheets: ((signal: AbortSignal) => Promise<void> | undefined) | undefined;
  readonly #wanted = new Map<SceneChunk, AbortController>();
  readonly #loaded = new Set<SceneChunk>();
  readonly #pending = new Map<SceneChunk, AbortSignal>();
  #active = 0;
  readonly #ready = new Map<SceneChunk, () => void>();
  #cancel: (() => void) | undefined;
  readonly #failures = new Map<SceneChunk, number>();
  readonly #added: (chunk: LoadedPart) => void;
  readonly #removed: (chunk: SceneChunk) => void;
  readonly #failed: (cause: unknown) => void;

  constructor(
    assets: SceneAssets,
    url: string,
    on: {
      readonly uploadSheets?: (signal: AbortSignal) => Promise<void> | undefined;
      readonly added: (chunk: LoadedPart) => void;
      readonly removed: (chunk: SceneChunk) => void;
      readonly failed: (cause: unknown) => void;
    },
  ) {
    this.#assets = assets;
    this.#chunks = [...assets.manifest.chunks, ...(assets.manifest.details ?? [])];
    this.#base = new URL(url, location.href);
    this.#ranged = this.#chunks.some((chunk) => chunk.range !== undefined);
    this.#added = on.added;
    this.#uploadSheets = on.uploadSheets;
    this.#removed = on.removed;
    this.#failed = on.failed;
  }

  // A chunk is dropped only well past the distance it loads at, so an orbit does not thrash.
  update(view: Frame | Vector, first = false): void {
    const { manifest } = this.#assets;
    const chunks = this.#chunks;
    if (
      !this.#ranged &&
      !this.#pending.size &&
      !this.#coarse.size &&
      this.#wanted.size === chunks.length
    )
      return;
    const eye = "forward" in view ? eyeOf(view) : view;
    const target: Vector = first && "forward" in view ? [view.x, view.y, view.z] : eye;
    const visible = "forward" in view ? inSight(manifest, view, eye) : undefined;
    const distance = "forward" in view ? view.distance : 0;
    // Start restoring the originals before the overview's largest simplification spans a pixel.
    const fullRange = "forward" in view ? view.height * LENS : Infinity;
    const closest = Math.min(distance, closestShadow(shadowSpan(distance, manifest.world.size)));
    const near: Array<{ chunk: SceneChunk; distance: number }> = [];
    // Decide for all visible users before the first request for a shared library.
    this.#nearLibraries.clear();
    let dropped = false;
    for (const chunk of chunks) {
      const known = this.#wanted.get(chunk);
      const hidden = chunk.tier !== undefined && (first || !shown(chunk.tier, closest));
      if (known && chunk.range === undefined && this.#loaded.has(chunk) && !this.#coarse.has(chunk))
        continue;
      const inView = !hidden && (!visible || visible(chunk));
      const range = chunkDistance(manifest, chunk, eye);
      const close = inView && range <= fullRange;
      if (close) for (const at of chunk.libraries) this.#nearLibraries.add(at);
      if (known === undefined) {
        if (hidden || (!first && !inView)) continue;
        if ((this.#failures.get(chunk) ?? 0) >= MOST_FAILURES) continue;
        const priority = first ? chunkDistance(manifest, chunk, target) : range;
        if (priority <= (chunk.range ?? Infinity)) near.push({ chunk, distance: priority });
      } else if (
        (chunk.range !== undefined && range > chunk.range * 1.4) ||
        (this.#pending.has(chunk) && !this.#loaded.has(chunk) && !inView)
      ) {
        known.abort();
        this.#pending.delete(chunk);
        this.#wanted.delete(chunk);
        this.#ready.delete(chunk);
        this.#coarse.delete(chunk);
        this.#refining.delete(chunk);
        dropped = true;
        if (this.#loaded.delete(chunk)) {
          if (chunk.tier === undefined) this.#assets.terrain.unload(chunk);
          this.#removed(chunk);
        }
      } else if (
        this.#coarse.has(chunk) &&
        !this.#refining.has(chunk) &&
        (this.#failures.get(chunk) ?? 0) < MOST_FAILURES &&
        close
      ) {
        this.#refining.add(chunk);
        this.#pending.set(chunk, known.signal);
      }
    }
    // Load the ground under the camera first.
    near.sort((one, other) => one.distance - other.distance);
    for (const { chunk } of near) {
      const controller = new AbortController();
      this.#wanted.set(chunk, controller);
      this.#pending.set(chunk, controller.signal);
      // Showing this chunk triggers the first draw, which requests the rest.
      if (first) break;
    }
    if (dropped) this.#forgetLibraries();
    this.#startPending();
  }

  // A wide view can otherwise start an entire region's fetches and decompression in one frame.
  #startPending(): void {
    for (const [chunk, signal] of this.#pending) {
      if (this.#active >= DOWNLOADS) break;
      this.#pending.delete(chunk);
      this.#active++;
      void this.#load(chunk, signal).finally(() => {
        this.#active--;
        this.#startPending();
      });
    }
  }

  #forgetLibraries(): void {
    if (!this.#libraries.size && !this.#previews.size) return;
    const used = new Set<number>();
    for (const { libraries } of this.#wanted.keys()) {
      for (const library of libraries) used.add(library);
    }
    for (const cache of [this.#libraries, this.#previews])
      for (const library of cache.keys()) if (!used.has(library)) cache.delete(library);
  }

  #pack(file: string, signal = this.#libraryLoads.signal): Promise<Pack> {
    const early = this.#assets.opening.get(file);
    if (early) {
      this.#assets.opening.delete(file);
      return early;
    }
    const priority = this.#loaded.size ? "low" : "auto";
    return Effect.runPromise(loadPack(new URL(file, this.#base).href, priority), { signal });
  }

  #library(at: number, distant = false): Promise<Library> {
    const known = this.#libraries.get(at);
    if (known !== undefined) return known;
    const listed = this.#assets.manifest.libraries[at];
    if (distant && listed?.preview && !this.#assets.opening.has(listed.file)) {
      const cached = this.#previews.get(at);
      if (cached) return cached;
      const preview = this.#pack(listed.preview)
        .then((pack) =>
          readLibrary(pack, listed.count).map((model) => ({ ...model, preview: true as const })),
        )
        .catch((cause: unknown) => {
          if (this.#libraryLoads.signal.aborted) throw cause;
          this.#previews.delete(at);
          return this.#library(at);
        });
      this.#previews.set(at, preview);
      return preview;
    }
    const next =
      listed === undefined
        ? Promise.reject(new PackError(`no library ${at}`))
        : this.#pack(listed.file).then(
            (pack) =>
              this.#assets.city?.read(pack, listed.count) ?? readLibrary(pack, listed.count),
          );
    this.#libraries.set(at, next);
    this.#previews.delete(at);
    void next.catch(() => {
      if (this.#libraries.get(at) === next) this.#libraries.delete(at);
    });
    return next;
  }

  async #load(chunk: StreamChunk, signal: AbortSignal): Promise<void> {
    try {
      const { loadSheets, manifest } = this.#assets;
      const coarse = this.#coarse.get(chunk);
      if (coarse) {
        const libraries = new Map(
          await Promise.all(
            chunk.libraries.map(async (at) => [at, await this.#library(at)] as const),
          ),
        );
        if (signal.aborted) return;
        this.#ready.set(chunk, () => {
          const placed = coarse.placed.map((item) => ({
            ...item,
            model: modelOf(manifest, chunk, libraries, item.id),
          }));
          this.#added({ ...coarse, placed });
          this.#coarse.delete(chunk);
          this.#refining.delete(chunk);
        });
        this.#cancel ??= whenIdle(this.#drain, CHUNK_IDLE);
        return;
      }
      const source = this.#pack(chunk.file, signal);
      let landscape: LoadedChunk | undefined;
      if (loadSheets && !this.#loaded.size && !chunk.tier && chunk.libraries.length) {
        const pack = await source;
        // A prefetched pack can resolve in the same task as shader setup and the base terrain.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) return;
        landscape = readLandscape(this.#assets, chunk, pack, []);
        // The opening upload also paints all the pins. Give input a turn after meshing the patch.
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
        if (signal.aborted) {
          this.#assets.terrain.unload(chunk);
          return;
        }
        this.#loaded.add(chunk);
        this.#added(landscape);
        if (signal.aborted) return;
      }
      if (chunk.libraries.length && !this.#sheetRequest) {
        const { signal } = this.#libraryLoads;
        const images = loadSheets ? Effect.runPromise(loadSheets, { signal }) : Promise.resolve();
        this.#sheetRequest = images
          .then(() => this.#uploadSheets?.(signal))
          .catch((cause: unknown) => {
            this.#sheetRequest = undefined;
            throw cause;
          });
      }
      const [pack, , ...libraries] = await Promise.all([
        source,
        chunk.libraries.length ? this.#sheetRequest : undefined,
        ...chunk.libraries.map(
          async (at) => [at, await this.#library(at, !this.#nearLibraries.has(at))] as const,
        ),
      ]);
      if (signal.aborted) return;
      const add = () => {
        const placed = readPlacements(manifest, chunk, pack, new Map(libraries));
        const loaded = landscape
          ? { ...landscape, placed }
          : chunk.tier === undefined
            ? readLandscape(this.#assets, chunk, pack, placed)
            : { chunk, placed };
        this.#loaded.add(chunk);
        if (placed.some(({ model }) => model.preview)) this.#coarse.set(chunk, loaded);
        this.#added(loaded);
        if (!this.#coarse.size && this.#loaded.size === this.#chunks.length)
          this.#assets.city?.close();
      };
      if (!this.#loaded.size) return add();
      this.#ready.set(chunk, add);
      this.#cancel ??= whenIdle(this.#drain, CHUNK_IDLE);
    } catch (cause) {
      if (signal.aborted) return;
      this.#failure(chunk, cause);
    }
  }

  // A shared library can unblock many chunks together. Yield between uploads to let input through.
  readonly #drain = (left: () => number): void => {
    this.#cancel = undefined;
    for (const [chunk, add] of this.#ready) {
      this.#ready.delete(chunk);
      try {
        add();
      } catch (cause) {
        this.#failure(chunk, cause);
      }
      if (left() <= 0) break;
    }
    if (this.#ready.size) this.#cancel = whenIdle(this.#drain, CHUNK_IDLE);
  };

  #failure(chunk: SceneChunk, cause: unknown): void {
    // Asked for again when the camera next moves.
    this.#failures.set(chunk, (this.#failures.get(chunk) ?? 0) + 1);
    if (!this.#refining.delete(chunk)) this.#wanted.delete(chunk);
    this.#forgetLibraries();
    this.#failed(cause);
  }

  dispose(): void {
    this.#cancel?.();
    this.#cancel = undefined;
    this.#ready.clear();
    this.#pending.clear();
    for (const controller of this.#wanted.values()) controller.abort();
    this.#wanted.clear();
    this.#libraryLoads.abort();
    this.#assets.city?.close();
    this.#libraries.clear();
    this.#previews.clear();
    this.#coarse.clear();
    this.#refining.clear();
    this.#nearLibraries.clear();
  }
}

function chunkDistance(
  manifest: SceneManifest,
  { cells: [west, south, east, north] }: SceneChunk,
  [x, y, z]: readonly [number, number, number],
): number {
  const { minX, minY } = manifest.world;
  const spacing = manifest.world.size / manifest.overview.cells;
  const across = Math.max(minX + west * spacing - x, 0, x - minX - east * spacing);
  const along = Math.max(minY + south * spacing - y, 0, y - minY - north * spacing);
  return Math.hypot(across, along, Math.max(0, z - manifest.relief.max));
}

const MATRIX = 12;

export function readChunk(
  assets: SceneAssets,
  chunk: SceneChunk,
  pack: Pack,
  libraries: ReadonlyMap<number, Library>,
): LoadedChunk {
  const placed = readPlacements(assets.manifest, chunk, pack, libraries);
  return readLandscape(assets, chunk, pack, placed);
}

function readLandscape(
  { manifest, terrain }: SceneAssets,
  chunk: SceneChunk,
  pack: Pack,
  placed: LoadedChunk["placed"],
): LoadedChunk {
  // Before the trees, which stand on the finer ground.
  const patch = terrain.load(chunk, pack);
  return { chunk, patch, placed, trees: readTrees(manifest, terrain, chunk, pack) };
}

function modelOf(
  manifest: SceneManifest,
  chunk: SceneChunk,
  libraries: ReadonlyMap<number, Library>,
  id: number,
): Model {
  for (const [at, models] of libraries) {
    const listed = manifest.libraries[at];
    const model = listed === undefined ? undefined : models[id - listed.first];
    if (model !== undefined) return model;
  }
  throw new PackError(`chunk ${chunk.id} lists no library with model ${id}`);
}

function readPlacements(
  manifest: SceneManifest,
  chunk: SceneChunk,
  pack: Pack,
  libraries: ReadonlyMap<number, Library>,
): LoadedChunk["placed"] {
  const groups = pack.has("groups") ? pack.read("groups", "u32") : new Uint32Array();
  const stored = pack.has("placements") ? pack.read("placements", "i32") : new Int32Array();
  let at = 0;
  const placed = Array.from({ length: groups.length / 2 }, (_, group) => {
    const id = groups[2 * group]!;
    const length = MATRIX * groups[2 * group + 1]!;
    if (at + length > stored.length) throw new PackError(`chunk ${chunk.id} has cut placements`);
    const model = modelOf(manifest, chunk, libraries, id);
    const matrices = new Float32Array(length);
    for (let start = 0; start < length; start += MATRIX) {
      for (let part = 0; part < 9; part++) matrices[start + part] = stored[at++]! / 10_000;
      for (let part = 9; part < MATRIX; part++) matrices[start + part] = stored[at++]! / 100;
    }
    return { id, model, matrices };
  });
  if (at !== stored.length) throw new PackError(`chunk ${chunk.id} has cut placements`);
  return placed;
}

// Trees keep 0.1 m steps from the chunk's southwest corner.
const TREE_STEP = 0.1;

function readTrees(
  manifest: SceneAssets["manifest"],
  terrain: Terrain,
  chunk: SceneChunk,
  pack: Pack,
): ReadonlyArray<Float32Array> {
  const species = manifest.trees?.species ?? [];
  if (!pack.has("treeKind")) return species.map(() => new Float32Array());
  const kinds = pack.read("treeKind", "u8");
  const xs = pack.read("treeX", "u16");
  const ys = pack.read("treeY", "u16");
  const heights = pack.read("treeHeight", "u8");
  const zs = pack.has("treeZ") ? pack.read("treeZ", "u16") : undefined;
  const count = kinds.length;
  if (
    xs.length !== count ||
    ys.length !== count ||
    heights.length !== count ||
    (zs !== undefined && zs.length !== count)
  )
    throw new PackError(`chunk ${chunk.id} has cut trees`);
  const items = species.map((): Array<number> => []);
  const west = manifest.world.minX + chunk.cells[0] * terrain.spacing;
  const south = manifest.world.minY + chunk.cells[1] * terrain.spacing;
  for (let at = 0; at < count; at++) {
    const kind = kinds[at]!;
    const list = items[kind];
    const kindOf = species[kind];
    if (list === undefined || kindOf === undefined)
      throw new PackError(`chunk ${chunk.id} names tree species ${kind}`);
    const x = west + xs[at]! * TREE_STEP;
    const y = south + ys[at]! * TREE_STEP;
    const z = zs === undefined ? terrain.ground(x, y) : manifest.relief.min + zs[at]! * TREE_STEP;
    const level = terrain.level(x, y);
    if (level !== DRY && z < level - 0.2) continue;
    const seed = Math.sin(x * 127 + y * 311) * 438.134;
    const random = seed - Math.floor(seed);
    // Set a little into the ground, so a trunk on a slope does not float.
    list.push(x, y, z - 0.5, heights[at]! * kindOf.step * (0.84 + 0.3 * random), random);
  }
  return items.map((list) => new Float32Array(list));
}
