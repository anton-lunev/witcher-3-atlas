import { Effect, Schema } from "effect";
import { expect, onTestFinished, test, vi } from "vitest";
import { gzipSync } from "node:zlib";
import { SceneManifest } from "../../src/data/scene-schema.ts";
import type { LoadedChunk, LoadedPart, SceneAssets } from "../../src/scene/assets.ts";
import { frameOf, resolutionAt } from "../../src/scene/camera.ts";
import { Grass } from "../../src/scene/grass.ts";
import { CUTOUT, readLibrary, SHEET_STRIDE } from "../../src/scene/library.ts";
import { ChunkLoader, openScene, readChunk } from "../../src/scene/load.ts";
import { openPack, PackError } from "../../src/scene/pack.ts";
import { DRY, Terrain } from "../../src/scene/terrain.ts";
import { writeContainer } from "../../tools/scene/container.ts";
import { prototypeMaterial } from "../../tools/scene/intermediate.ts";
import { packScene, type PackOptions } from "../../tools/scene/pack.ts";
import type { SceneSource } from "../../tools/scene/source.ts";
import { heightAt, source } from "./source.ts";

const gzip = (bytes: Uint8Array): Uint8Array => gzipSync(bytes);

const opened = async (made: SceneSource, options: PackOptions = {}) => {
  const { manifest: name, files } = packScene(made, { gzip, ...options });
  const file = (at: string): ArrayBuffer => Uint8Array.from(files.get(at)!).buffer;
  const manifest = Schema.decodeSync(Schema.fromJsonString(SceneManifest))(
    new TextDecoder().decode(file(name)),
  );
  const overview = await openPack(file(manifest.overview.file));
  const terrain = new Terrain(manifest, manifest.chunks, overview);
  const assets = { manifest, terrain, opening: new Map() } as unknown as SceneAssets;
  const libraries = await Promise.all(
    manifest.libraries.map(async ({ file: at, count }) =>
      readLibrary(await openPack(file(at)), count),
    ),
  );
  const load = async (id: string): Promise<LoadedChunk> => {
    const chunk = manifest.chunks.find((listed) => listed.id === id)!;
    const listed = chunk.libraries.map((at) => [at, libraries[at]!] as const);
    return readChunk(assets, chunk, await openPack(file(chunk.file)), new Map(listed));
  };
  return { assets, manifest, files, overview, terrain, load };
};

const streaming = async (
  range?: number,
  made = source(),
  splitDetails = false,
  options: PackOptions = {},
) => {
  const { assets, manifest, files } = await opened(made, {
    chunkCells: 2,
    range,
    splitDetails,
    ...options,
  });
  const requests: string[] = [];
  const corrupt = new Set<string>();
  const added: string[] = [];
  const arrivals: LoadedPart[] = [];
  const removed: string[] = [];
  const failed = vi.fn();
  vi.stubGlobal("location", new URL("https://atlas.invalid/"));
  vi.stubGlobal("fetch", async (url: string) => {
    const file = new URL(url).pathname.slice(1);
    requests.push(file);
    if (corrupt.has(file)) return new Response("cut pack");
    return new Response(Uint8Array.from(files.get(file)!));
  });
  const loader = new ChunkLoader(assets, "/scene.json", {
    added: (part) => {
      added.push(part.chunk.id);
      arrivals.push(part);
    },
    removed: (chunk) => removed.push(chunk.id),
    failed,
  });
  onTestFinished(() => {
    loader.dispose();
    vi.unstubAllGlobals();
  });
  return {
    loader,
    requests,
    added,
    arrivals,
    removed,
    failed,
    manifest,
    corrupt,
    terrain: assets.terrain,
  };
};

const overviewScene = () => {
  const side = 32;
  const count = side ** 2;
  const vertices = new Int16Array(count * 6);
  const corners: number[] = [];
  for (let i = 0; i < count; i++) {
    vertices[i] = !i ? 0 : i % side ? 10 : -10 * (side - 1);
    vertices[count + i] = i && i % side === 0 ? 10 : 0;
    vertices[5 * count + i] = 7;
    if (i % side && i >= side) corners.push(i - side - 1, i - side, i, i - side - 1, i, i - 1);
  }
  const indices = Uint16Array.from(corners, (index, i) => index - (corners[i - 1] ?? 0));
  const model = { ...source().models[0]!, vertices, indices };
  return streaming(undefined, source({ models: [model] }), true, {
    overviewModels: true,
    gzip: (bytes) => gzipSync(bytes, { level: 0 }),
  });
};

const atScale = (resolution: number) =>
  frameOf({ x: 0, y: 0, resolution }, { turn: 0, tilt: 0 }, [800, 600], () => 0);

test("an overview shares compact models and restores the originals without reloading land", async () => {
  const { loader, requests, arrivals, manifest, failed, removed } = await overviewScene();
  const library = manifest.libraries[0]!;
  expect(library.preview).toBeDefined();
  loader.update(atScale(6));
  await expect.poll(() => arrivals.length).toBe(4);
  expect(requests.filter((file) => file === library.preview)).toHaveLength(1);
  expect(requests).not.toContain(library.file);
  const first = arrivals[0]!;
  const coarse = first.placed[0]!;
  expect(coarse.model.preview).toBe(true);
  expect(coarse.model.vertices.length).toBeLessThan(32 * 32 * 6);
  loader.update(atScale(0.2));
  loader.update(atScale(0.2));
  await expect.poll(() => arrivals.length).toBe(8);
  const full = arrivals.slice(4).find((part) => part.chunk === first.chunk)!;
  expect(full.placed[0]!.model.indices).toHaveLength(31 * 31 * 6);
  expect(full.placed[0]!.model.preview).toBeUndefined();
  expect(full.placed[0]!.matrices).toBe(coarse.matrices);
  expect("patch" in full && "patch" in first && full.patch === first.patch).toBe(true);
  loader.update(atScale(6));
  expect(requests.filter((file) => file === library.file)).toHaveLength(1);
  expect(requests).toHaveLength(6);
  expect(removed).toEqual([]);
  expect(failed).not.toHaveBeenCalled();
});

test("a corrupt optional overview falls back to the original shared library", async () => {
  const { loader, manifest, corrupt, requests, arrivals, failed } = await overviewScene();
  const library = manifest.libraries[0]!;
  corrupt.add(library.preview!);
  loader.update(atScale(6));
  await expect.poll(() => arrivals.length).toBe(4);
  expect(requests.filter((file) => file === library.file)).toHaveLength(1);
  expect(arrivals.every((part) => !part.placed[0]!.model.preview)).toBe(true);
  expect(failed).not.toHaveBeenCalled();
});

test("one close user of a shared library avoids a duplicate overview request", async () => {
  const { loader, manifest, requests, arrivals } = await overviewScene();
  const view = { ...atScale(2), x: 15, y: 15, z: manifest.relief.max - 0.01 };
  loader.update(view);
  await expect.poll(() => arrivals.length).toBe(4);
  expect(requests.filter((file) => file === manifest.libraries[0]!.file)).toHaveLength(1);
  expect(requests).not.toContain(manifest.libraries[0]!.preview);
});

test("a close opening goes straight to full detail", async () => {
  const { loader, manifest, requests, arrivals } = await overviewScene();
  loader.update(atScale(0.2), true);
  await expect.poll(() => arrivals.length).toBe(1);
  expect(requests).toContain(manifest.libraries[0]!.file);
  expect(requests).not.toContain(manifest.libraries[0]!.preview);
});

function openingScene(splitDetails = false, distance = 0) {
  const { files, manifest } = packScene(source(), { gzip, chunkCells: 2, splitDetails });
  const requests: string[] = [];
  const geometry: AbortSignal[] = [];
  const scene = new AbortController();
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const close = vi.fn();
  const decode = vi.fn(async () => {
    if (decode.mock.calls.length > 1) await pending;
    return { width: 1, height: 1, close };
  });
  vi.stubGlobal("location", new URL("https://atlas.invalid/"));
  vi.stubGlobal("createImageBitmap", decode);
  vi.stubGlobal("fetch", async (url: string, { signal }: { signal: AbortSignal }) => {
    const file = new URL(url, location.href).pathname.slice(1);
    requests.push(file);
    if (file.startsWith("chunk.") || file.startsWith("models.")) {
      geometry.push(signal);
      await pending;
    }
    return new Response(Uint8Array.from(files.get(file)!));
  });
  onTestFinished(() => {
    scene.abort();
    finish();
    vi.unstubAllGlobals();
  });
  const data = Schema.decodeSync(Schema.fromJsonString(SceneManifest))(
    new TextDecoder().decode(files.get(manifest)),
  );
  const open = openScene(manifest, [15, 15], scene.signal, distance);
  return { open, data, manifest, scene, requests, geometry, decode, close, finish };
}

test("the initial view requests just the nearest chunk until the first draw", async () => {
  const { loader, requests, added, manifest } = await streaming();
  loader.update([15, 15, 0], true);
  await expect.poll(() => added).toEqual(["1-1"]);
  expect(requests.filter((file) => file.startsWith("chunk."))).toEqual([manifest.chunks[3]!.file]);
  loader.update([15, 15, 0]);
  await expect.poll(() => added.length).toBe(4);
  expect(new Set(requests).size).toBe(requests.length);
});

test("a close view skips unseen libraries, follows a pan and keeps the horizon when tilted", async () => {
  const made = source({ world: { minX: -2000, minY: -2000, size: 4000 } });
  const { loader, added, removed, requests, manifest, failed } = await streaming(undefined, made);
  const view = (x: number, y: number, tilt = 0) =>
    frameOf({ x, y, resolution: 0.15 }, { turn: 0, tilt }, [800, 600], () => 0);
  loader.update(view(-500, -500));
  await expect.poll(() => added).toEqual(["0-0"]);
  expect(requests).toEqual([manifest.chunks[0]!.file, manifest.libraries[0]!.file]);
  loader.update(view(500, -500));
  await expect.poll(() => added).toEqual(["0-0", "1-0"]);
  expect(requests).not.toContain(manifest.libraries[1]!.file);
  loader.update(view(500, -500, 70));
  await expect.poll(() => added).toContain("1-1");
  loader.update(view(-500, -500));
  expect(removed).toEqual([]);
  expect(new Set(requests).size).toBe(requests.length);
  expect(failed).not.toHaveBeenCalled();
});

test("opening geometry only prefetches base libraries when props are split out", async () => {
  const { open, data, scene, requests, finish } = openingScene(true);
  const opening = Effect.runPromise(open, { signal: scene.signal });
  const base = data.chunks[3]!;
  await expect.poll(() => requests).toContain(base.file);
  finish();
  await opening;
  expect(requests.filter((file) => file.startsWith("models."))).toEqual(
    base.libraries.map((i) => data.libraries[i]!.file),
  );
  expect(requests).not.toContain(data.details![0]!.file);
});

test("a wide opening shows the landscape before requesting building textures and models", async () => {
  const { open, manifest, scene, requests, finish, decode, close } = openingScene(true, 950);
  finish();
  const assets = await Effect.runPromise(open, { signal: scene.signal });
  const base = assets.manifest.chunks[3]!;
  const initial = [
    manifest,
    assets.manifest.overview.file,
    assets.manifest.ground,
    assets.manifest.surfaces,
    assets.manifest.trees!.file,
    base.file,
  ];
  const loadGround = vi.spyOn(assets.terrain, "load");
  const stages: Array<{ files: string[]; part: LoadedChunk }> = [];
  const failed = vi.fn();
  let finishUpload!: () => void;
  const uploaded = new Promise<void>((resolve) => {
    finishUpload = resolve;
  });
  const uploadSheets = vi.fn(() => uploaded);
  const loader = new ChunkLoader(assets, manifest, {
    uploadSheets,
    added: (part) => {
      if ("patch" in part && part.chunk === base) stages.push({ files: [...requests], part });
    },
    failed,
    removed: vi.fn(),
  });
  onTestFinished(() => loader.dispose());
  loader.update([15, 15, 0], true);
  await expect.poll(() => uploadSheets.mock.calls.length).toBe(1);
  expect(stages).toHaveLength(1);
  expect(assets.sheets.facade).toHaveLength(2);
  finishUpload();
  await expect.poll(() => stages.length).toBe(2);
  const [ground, complete] = stages;
  expect(ground!.files.sort()).toEqual(initial.sort());
  expect(ground!.part.placed).toEqual([]);
  expect(complete!.part.patch).toBe(ground!.part.patch);
  expect(complete!.part.trees).toBe(ground!.part.trees);
  expect(loadGround).toHaveBeenCalledTimes(1);
  expect(complete!.part.placed).toHaveLength(1);
  expect(new Set(requests).size).toBe(requests.length);
  expect(failed).not.toHaveBeenCalled();
  scene.abort();
  expect(close).toHaveBeenCalledTimes(decode.mock.calls.length);
});

test("zooming fetches each hidden tier once, in time for shadows and without replacing terrain", async () => {
  const [common, prop] = source().models;
  const made = source({
    world: { minX: -4000, minY: -4000, size: 8000 },
    models: [common!, prop!, { ...prop!, tier: 1, placements: prop!.placements.slice(0, 12) }],
  });
  const { loader, requests, added, removed, failed, manifest, terrain } = await streaming(
    undefined,
    made,
    true,
  );
  const base = manifest.chunks[3]!;
  const [medium, close] = manifest.details!;
  const loadGround = vi.spyOn(terrain, "load");
  const zoom = (distance: number) =>
    loader.update(
      frameOf(
        { x: 1500, y: 1500, resolution: resolutionAt(distance, 600) },
        { turn: 0, tilt: 0 },
        [800, 600],
        () => 0,
      ),
    );
  zoom(950);
  await expect.poll(() => added).toEqual([base.id]);
  expect(requests).toEqual([base.file, ...base.libraries.map((i) => manifest.libraries[i]!.file)]);
  zoom(580);
  await expect.poll(() => added).toEqual([base.id, medium!.id]);
  expect(requests).not.toContain(close!.file);
  zoom(270);
  await expect.poll(() => added).toEqual([base.id, medium!.id, close!.id]);
  zoom(950);
  zoom(120);
  expect(new Set(requests).size).toBe(requests.length);
  expect(loadGround).toHaveBeenCalledTimes(1);
  expect(removed).toEqual([]);
  expect(failed).not.toHaveBeenCalled();
});

test("leaving a region drops queued chunks and aborts in-flight downloads", async () => {
  const { assets, manifest } = await opened(source(), { chunkCells: 1 });
  const chunks: AbortSignal[] = [];
  vi.stubGlobal("location", new URL("https://atlas.invalid/"));
  vi.stubGlobal("fetch", async (url: string, { signal }: { signal: AbortSignal }) => {
    if (url.includes("chunk.")) chunks.push(signal);
    return await new Promise<Response>((_, reject) =>
      signal.addEventListener("abort", () => reject(signal.reason)),
    );
  });
  const added = vi.fn();
  const loader = new ChunkLoader(assets, "/scene.json", {
    added,
    removed: vi.fn(),
    failed: vi.fn(),
  });
  onTestFinished(() => {
    loader.dispose();
    vi.unstubAllGlobals();
  });
  loader.update([-15, -15, 0]);
  await expect.poll(() => chunks.length).toBeGreaterThan(0);
  const started = chunks.length;
  expect(started).toBeLessThan(manifest.chunks.length);
  loader.dispose();
  await expect.poll(() => chunks.every((signal) => signal.aborted)).toBe(true);
  expect(chunks).toHaveLength(started);
  expect(added).not.toHaveBeenCalled();
});

test("the opening chunk and its libraries load alongside the artwork and are reused", async () => {
  const { open, data, manifest, scene, requests, decode, close, finish } = openingScene();
  const opening = Effect.runPromise(open, { signal: scene.signal });
  await expect.poll(() => requests).toContain(data.chunks[3]!.file);
  for (const library of data.libraries) expect(requests).toContain(library.file);
  expect(requests).not.toContain(data.chunks[0]!.file);
  finish();
  const assets = await opening;
  const added = vi.fn();
  const failed = vi.fn();
  const loader = new ChunkLoader(assets, manifest, { added, failed, removed: vi.fn() });
  onTestFinished(() => loader.dispose());
  loader.update([15, 15, 0]);
  await expect.poll(() => added.mock.calls.length).toBe(4);
  expect(failed).not.toHaveBeenCalled();
  expect(new Set(requests).size).toBe(requests.length);
  expect(close).not.toHaveBeenCalled();
  scene.abort();
  expect(close).toHaveBeenCalledTimes(decode.mock.calls.length);
});

test("leaving during startup cancels geometry and frees completed and late bitmaps", async () => {
  const { open, scene, geometry, decode, close, finish } = openingScene();
  const opening = Effect.runPromiseExit(open, { signal: scene.signal });
  await expect.poll(() => decode.mock.calls.length).toBeGreaterThan(1);
  scene.abort();
  await opening;
  expect(geometry.length).toBeGreaterThan(1);
  expect(geometry.every((signal) => signal.aborted)).toBe(true);
  expect(close).toHaveBeenCalledTimes(1);
  finish();
  await expect.poll(() => close.mock.calls.length).toBe(decode.mock.calls.length);
});

test("an unrestricted pack starts nearest first and keeps every chunk through a pan and zoom", async () => {
  const { loader, requests, added, removed, failed, manifest } = await streaming();
  loader.update([15, 15, 0]);
  loader.update([-15, -15, 0]);
  await expect.poll(() => added.length).toBe(4);
  loader.update([0, 0, 1000]);
  expect(requests[0]).toBe(manifest.chunks[3]!.file);
  expect(requests).toHaveLength(manifest.chunks.length + manifest.libraries.length);
  expect(removed).toEqual([]);
  expect(failed).not.toHaveBeenCalled();
});

test("retrying a broken chunk leaves the other chunks' model library intact", async () => {
  const { loader, requests, added, failed, manifest, corrupt } = await streaming();
  const broken = manifest.chunks[0]!.file;
  corrupt.add(broken);
  loader.update([15, 15, 0]);
  await expect.poll(() => failed.mock.calls.length).toBe(1);
  await expect.poll(() => added.length).toBe(3);
  corrupt.clear();
  const count = requests.length;
  loader.update([-15, -15, 0]);
  await expect.poll(() => added.length).toBe(4);
  expect(requests.slice(count)).toEqual([broken]);
});

test("ranged chunks keep their shared library across a pan and release it outside the region", async () => {
  const { loader, requests, added, removed, manifest } = await streaming(10);
  const shared = manifest.libraries[0]!.file;
  loader.update([-15, -15, 0]);
  await expect.poll(() => added).toEqual(["0-0"]);
  loader.update([12, -15, 0]);
  expect(removed).toEqual([]);
  loader.update([15, -15, 0]);
  await expect.poll(() => added).toEqual(["0-0", "1-0"]);
  expect(removed).toEqual(["0-0"]);
  expect(requests.filter((file) => file === shared)).toHaveLength(1);
  loader.update([15, -15, 1000]);
  expect(removed).toEqual(["0-0", "1-0"]);
  loader.update([-15, -15, 0]);
  await expect.poll(() => added).toEqual(["0-0", "1-0", "0-0"]);
  expect(requests.filter((file) => file === shared)).toHaveLength(2);
});

test("a zoom beyond range drops queued terrain before it can reach the renderer", async () => {
  const { loader, added, removed, failed } = await streaming(10);
  let resume: IdleRequestCallback | undefined;
  vi.stubGlobal("requestIdleCallback", (callback: IdleRequestCallback) => {
    resume = callback;
    return 1;
  });
  vi.stubGlobal("cancelIdleCallback", vi.fn());
  loader.update([-15, -15, 0]);
  await expect.poll(() => added).toEqual(["0-0"]);
  loader.update([0, -15, 0]);
  await expect.poll(() => resume).toBeDefined();
  loader.update([0, -15, 1000]);
  resume!({ didTimeout: false, timeRemaining: () => 10 });
  expect(added).toEqual(["0-0"]);
  expect(removed).toEqual(["0-0"]);
  expect(failed).not.toHaveBeenCalled();
});

test("a terrain opening lowers only the mapped part of its patch and unloads with it", async () => {
  const { terrain, load, manifest } = await opened(
    source({ openings: Int16Array.of(6, 30, -50), water: undefined }),
    { chunkCells: 2 },
  );
  const chunk = manifest.chunks[0]!;
  const original = terrain.ground(-17.5, -7.5);
  const { patch } = await load(chunk.id);
  expect(terrain.ground(-17.5, -7.5)).toBeCloseTo(-5);
  expect(terrain.ground(-16, -7.5)).toBeCloseTo(heightAt(-16));
  expect(patch.indices.every((index) => index * 4 < patch.points.length)).toBe(true);
  terrain.unload(chunk);
  expect(terrain.ground(-17.5, -7.5)).toBe(original);
});

test("a dry landscape can have water inside a model", async () => {
  const { terrain } = await opened(source({ water: undefined, waterSlot: 8239 }));
  expect(terrain.water()).toBeUndefined();
  expect(terrain.waterSlot).toBe(8239);
  expect((await opened(source())).terrain.waterSlot).toBeUndefined();
  expect(() => packScene(source({ waterSlot: CUTOUT }), { gzip })).toThrow(
    "Invalid water material",
  );
});

test("the overview optionally carries local fog, dust, wet ground and mist", async () => {
  const atmosphere = new Uint8Array(256 * 256 * 4);
  atmosphere.set([240, 16, 128, 22], 256);
  const { overview } = await opened(source({ atmosphere }));
  expect(overview.read("atmosphere", "u8").slice(256, 260)).toEqual(
    Uint8Array.of(240, 16, 128, 22),
  );
  expect((await opened(source())).overview.has("atmosphere")).toBe(false);
  expect(() => packScene(source({ atmosphere: atmosphere.subarray(4) }), { gzip })).toThrow(
    "Invalid atmosphere grid",
  );
});

test("grass reuses the packed habitat and refreshes after a terrain change", async () => {
  const { manifest, overview, terrain } = await opened(
    source({ cover: new Uint8Array(64).fill(0x27) }),
  );
  const roads = new Uint8Array(16);
  const cover = overview.read("cover", "u8");
  const grass = new Grass({ manifest, roads, cover, terrain });
  const frame = frameOf(
    { x: 0, y: 0, resolution: 0.06 },
    { turn: 0, tilt: 35 },
    [800, 600],
    terrain.surface,
  );
  const data = grass.update(frame)!.slice();
  expect(data.some(Number.isFinite)).toBe(true);
  expect(grass.update(frame)).toBeUndefined();
  const casters = grass.update(frame, true)!.slice();
  expect(casters.length).toBeGreaterThan(0);
  expect(casters.every((value, i) => i % 5 !== 3 || value > 0)).toBe(true);
  expect(grass.update(frame, true)).toBeUndefined();
  expect(grass.update(frame)).toEqual(data);
  grass.invalidate();
  expect(grass.update(frame)).toEqual(data);
  roads.fill(5);
  grass.invalidate();
  expect(grass.update(frame)).toEqual(new Float32Array());
  roads.fill(0);
  cover.fill(7);
  grass.invalidate();
  expect(grass.update(frame)).toEqual(new Float32Array());
});

test.each([undefined, gzip])("a container gives back its sections", async (compress) => {
  const pack = await openPack(
    writeContainer(
      {
        bytes: { type: "u8", data: Uint8Array.of(1, 2, 3) },
        numbers: { type: "i32", data: new Int32Array(500).fill(-7) },
        none: { type: "u16", data: new Uint16Array() },
      },
      compress,
    ).buffer,
  );
  expect([...pack.read("bytes", "u8")]).toEqual([1, 2, 3]);
  expect(pack.read("numbers", "i32")).toEqual(new Int32Array(500).fill(-7));
  expect(pack.read("none", "u16")).toHaveLength(0);
  expect(pack.has("missing")).toBe(false);
  expect(() => pack.read("missing", "u8")).toThrow(PackError);
  expect(() => pack.read("bytes", "u16")).toThrow("holds u8, not u16");
});

test("a file that is no container, or a cut one, is refused", async () => {
  const whole = writeContainer({ numbers: { type: "i32", data: new Int32Array(8) } });
  await expect(openPack(new ArrayBuffer(4))).rejects.toThrow(PackError);
  await expect(openPack(new TextEncoder().encode("<!doctype html>").buffer)).rejects.toThrow(
    "not a pack",
  );
  await expect(openPack(whole.slice(0, 20).buffer)).rejects.toThrow("cut header");
  await expect(openPack(whole.slice(0, -8).buffer)).rejects.toThrow("cut section");
});

test("a pack carries the region's extent, heights and water levels", async () => {
  const { manifest, terrain, overview } = await opened(source());
  expect(manifest.region).toBe("fixture-land");
  expect(manifest.world).toEqual({ minX: -20, minY: -20, size: 40 });
  expect(manifest.relief.min).toBeCloseTo(-2, 5);
  // The highest placed structure, over the ground's own 2 m.
  expect(manifest.relief.max).toBeCloseTo(9, 5);
  for (const x of [-20, -5, 0, 7, 19]) expect(terrain.ground(x, 15)).toBeCloseTo(heightAt(x), 1);
  expect(terrain.level(-20, 0)).toBeCloseTo(-0.5, 1);
  expect(terrain.level(15, 0)).toBe(DRY);
  expect(terrain.surface(-20, 15)).toBeCloseTo(-0.5, 1);
  expect([...overview.read("roads", "u8")]).toEqual([...source().roads]);
});

test("a pin samples the rendered terrain triangle on either side of a ridge", async () => {
  const { heights } = source();
  heights.grid.fill(0);
  heights.grid[1] = 8;
  heights.grid[5] = 4;
  const { terrain } = await opened(source({ heights, water: undefined }));
  expect(terrain.surface(-15, -15)).toBeCloseTo(0);
  expect(terrain.surface(-12.5, -17.5)).toBeCloseTo(4);
  expect(terrain.surface(-17.5, -12.5)).toBeCloseTo(2);
});

test("a pin follows sloping water only in cells with a water surface", async () => {
  const water = new Float32Array(25).fill(DRY);
  water[0] = 2;
  water[1] = 4;
  water[5] = 3;
  water[6] = 8;
  const { terrain } = await opened(source({ water }));
  expect(terrain.surface(-15, -15)).toBeCloseTo(5);
  expect(terrain.surface(-9, -15)).toBeCloseTo(heightAt(-9));
});

test("water can be one level or absent", async () => {
  const sea = await opened(source({ water: 1.5 }));
  expect(sea.manifest.water).toEqual({ level: 1.5 });
  expect(sea.terrain.level(15, 15)).toBe(1.5);
  const dry = await opened(source({ water: undefined }));
  expect(dry.manifest.water).toBeUndefined();
  expect(dry.terrain.level(15, 15)).toBe(DRY);
  expect(dry.terrain.water()).toBeUndefined();
});

test("a small region is one chunk with everything in it", async () => {
  const { manifest, load } = await opened(source());
  expect(manifest.chunks.map(({ id, cells }) => ({ id, cells }))).toEqual([
    { id: "0-0", cells: [0, 0, 4, 4] },
  ]);
  const { placed, trees } = await load("0-0");
  expect(
    placed.map(({ matrices }) => matrices.length / 12).toSorted((one, other) => one - other),
  ).toEqual([2, 4]);
  // The tree in the water is not planted.
  expect(trees.map((list) => list.length / 5)).toEqual([1]);
});

test("a chunk holds what stands in its cells and names the libraries it needs", async () => {
  const { manifest, load } = await opened(source(), { chunkCells: 2 });
  expect(manifest.chunks.map(({ id }) => id)).toEqual(["0-0", "1-0", "0-1", "1-1"]);
  const northEast = await load("1-1");
  const places = northEast.placed.flatMap(({ matrices }) =>
    Array.from({ length: matrices.length / 12 }, (_, at) => [
      ...matrices.subarray(12 * at + 9, 12 * at + 12),
    ]),
  );
  expect(places).toHaveLength(3);
  expect(places).toEqual(
    expect.arrayContaining([
      [15, 15, 9],
      [12, 12, 1],
      [13, 12, 1],
    ]),
  );
  // Only this chunk loads the model it alone uses.
  expect(manifest.chunks.map(({ libraries }) => libraries.length)).toEqual([1, 1, 1, 2]);
  const [first] = northEast.placed;
  expect([...first!.matrices.subarray(0, 9)]).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  expect([...first!.model.indices]).toEqual([0, 1, 2]);
  expect([...first!.model.vertices.subarray(6, 12)]).toEqual([100, 0, 0, 1024, 0, 7]);
  const [tree] = (await load("1-0")).trees;
  expect(tree![0]).toBeCloseTo(15, 1);
  expect(tree![1]).toBeCloseTo(-5, 1);
});

test("shared models travel together only where the same chunks need them", async () => {
  const [shared] = source().models;
  const west = { ...shared!, placements: shared!.placements.slice(0, 36) };
  const east = { ...shared!, tier: 1, placements: shared!.placements.slice(12) };
  const { manifest, load } = await opened(source({ models: [west, east] }), { chunkCells: 2 });
  expect(manifest.chunks.map(({ libraries }) => libraries.length)).toEqual([1, 2, 2, 1]);
  expect((await load("0-0")).placed.map(({ model }) => model.tier)).toEqual([0]);
  expect((await load("1-1")).placed.map(({ model }) => model.tier)).toEqual([1]);
});

test("combining tiny libraries preserves every placement and stores each model once", async () => {
  const base = source().models[0]!;
  const models = Array.from({ length: 4 }, (_, tier) => ({
    ...base,
    tier,
    placements: base.placements.slice(tier * 12, (tier + 1) * 12),
  }));
  const { manifest, load } = await opened(source({ models: [...models, base] }), { chunkCells: 2 });
  expect(manifest.libraries).toHaveLength(4);
  expect(manifest.libraries.reduce((total, library) => total + library.count, 0)).toBe(5);
  for (const [tier, chunk] of manifest.chunks.entries()) {
    const { placed } = await load(chunk.id);
    expect(placed.map(({ model }) => model.tier).toSorted((a, b) => a - b)).toEqual([0, tier]);
  }
});

test("chunks stay loaded at any distance unless the packer is given a range", async () => {
  const whole = await opened(source(), { chunkCells: 2 });
  expect(whole.manifest.chunks.every(({ range }) => range === undefined)).toBe(true);
  const ranged = await opened(source(), { chunkCells: 2, range: 800 });
  expect(ranged.manifest.chunks.map(({ range }) => range)).toEqual([800, 800, 800, 800]);
});

test("coarse draw ranges cover each cell once across partial tiles and chunk boundaries", async () => {
  const cells = 68;
  const { terrain, manifest } = await opened(
    source({ heights: { cells, grid: new Float32Array((cells + 1) ** 2) }, water: undefined }),
    { chunkCells: 34 },
  );
  const seen = new Set<number>();
  let total = 0;
  for (const chunk of [undefined, ...manifest.chunks]) {
    const { indices, tiles } = terrain.coarse(chunk);
    total += indices.length;
    let cursor = 0;
    for (const { start, count } of tiles) {
      expect(start).toBe(cursor);
      expect(count % 6).toBe(0);
      for (let i = start; i < start + count; i += 6) seen.add(indices[i]!);
      cursor += count;
    }
    expect(cursor).toBe(indices.length);
  }
  expect(total).toBe(cells ** 2 * 6);
  expect(seen.size).toBe(cells ** 2);
});

test("depths follow the terrain diagonal under sloping water", async () => {
  const water = Float32Array.from({ length: 25 }, (_, i) => ((i * 13) % 7) - 3);
  const { terrain } = await opened(source({ water }));
  const depths = terrain.depths();
  const side = terrain.cells * terrain.depthSplit + 1;
  for (let row = 0; row < side - 1; row++)
    for (let column = 0; column < side - 1; column++) {
      const x = -20 + (column * terrain.spacing) / terrain.depthSplit;
      const y = -20 + (row * terrain.spacing) / terrain.depthSplit;
      const depth = terrain.level(x, y) - terrain.ground(x, y);
      expect(depths[row * side + column]).toBe(Math.round(85 + depth * 17));
    }
});

test("water depth follows the finer river bed when a chunk arrives and leaves", async () => {
  const { terrain, load, manifest } = await opened(source({ water: 0 }), { chunkCells: 2 });
  const chunk = manifest.chunks[0]!;
  const sample = () => terrain.depths(chunk)[3 * 5 + 2];
  expect(sample()).toBe(102);
  await load("0-0");
  expect(sample()).toBe(68);
  terrain.unload(chunk);
  expect(sample()).toBe(102);
});

test("a chunk's finer ground comes and goes with it, and meets the coarse ground at its edges", async () => {
  const { terrain, load, manifest } = await opened(source(), { chunkCells: 2 });
  expect(terrain.ground(-10, -5)).toBeCloseTo(heightAt(-10), 1);
  await load("0-0");
  // The refined cells share this edge, so its bump shows; the far edges stay straight.
  expect(terrain.ground(-10.001, -5)).toBeCloseTo(heightAt(-20) + 3, 1);
  expect(terrain.ground(-15, 0)).toBeCloseTo(heightAt(-15), 1);
  expect(terrain.ground(0, -5)).toBeCloseTo(heightAt(0), 1);
  terrain.unload(manifest.chunks[0]!);
  expect(terrain.ground(-10.001, -5)).toBeCloseTo(heightAt(-10), 1);
});

test("files are named by their content, so the same source packs to the same files", () => {
  const names = (made: SceneSource) => [...packScene(made, { gzip }).files.keys()].toSorted();
  expect(names(source())).toEqual(names(source()));
  expect(names(source({ water: 1 }))).not.toEqual(names(source()));
});

test("a pack the app could not read is not written", () => {
  expect(() => packScene(source({ roofTint: [Number.NaN, 1, 1] }))).toThrow();
  const grid = source().heights.grid.map((height, at) => (at === 0 ? 9000 : height));
  expect(() => packScene(source({ heights: { grid, cells: 4 } }))).toThrow("relief is too high");
});

test("the prototype's material numbers become a sheet, a layer and a cutout flag", () => {
  expect(prototypeMaterial(0)).toBe(0);
  expect(prototypeMaterial(1)).toBe(SHEET_STRIDE);
  expect(prototypeMaterial(255)).toBe(SHEET_STRIDE + 254);
  expect(prototypeMaterial(256)).toBe(2 * SHEET_STRIDE);
  expect(prototypeMaterial(512 + 300)).toBe(2 * SHEET_STRIDE + 44 + CUTOUT);
});
