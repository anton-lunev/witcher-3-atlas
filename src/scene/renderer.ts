import type { SceneChunk } from "../data/scene-schema.ts";
import type { LoadedPart, SceneAssets, Species } from "./assets.ts";
import { eyeOf, type Frame, LENS, seen } from "./camera.ts";
import { createFires } from "./fire.ts";
import type { CreatureLayer, CreaturePin } from "./creatures.ts";
import { Grass } from "./grass.ts";
import { uploadLevels } from "./prepare.ts";
import type { meshLevels } from "./detail.ts";
import type { Model, TreeShape } from "./library.ts";
import { closestShadow, shadowSpan, shown } from "./model-range.ts";
import {
  FRAGMENT,
  ROOM_FRAGMENT,
  ROOM_VERTEX,
  SKY_FRAGMENT,
  SKY_VERTEX,
  structureSource,
  forestSource,
  VERTEX,
} from "./shaders.ts";
import type { GroundTile, Mesh, PatchMesh } from "./terrain.ts";

// Cloud base in metres, overcast fraction and maximum opacity from above.
function cloudLayer(region: string): [number, number, number] {
  switch (region) {
    case "island-of-mist":
      return [140, 0.94, 0.42];
    case "skellige":
      return [380, 0.74, 0.36];
    case "kaer-morhen":
      return [640, 0.56, 0.38];
    case "toussaint":
      return [790, 0.09, 0.25];
    case "white-orchard":
      return [350, 0.21, 0.29];
    default:
      return [520, 0.39, 0.31];
  }
}

const MATRIX = 12;
const TREE = 5;
const TREE_INSTANCE = 6;
// A tree lower than this on the screen is not drawn.
const LEAST_PIXELS = 0.7;
const UNIFORMS = [
  "eye",
  "R",
  "U",
  "F",
  "lens",
  "mode",
  "bake",
  "world",
  "shadowFrame",
  "shadowDepth",
  "treeSize",
  "orbitRadius",
  "fogStart",
  "horizon",
  "reveal",
  "passage",
  "opening",
  "hdr",
  "waterTime",
  "waterOnly",
  "roofTint",
  "roofUnderlay",
] as const;
type Uniform = (typeof UNIFORMS)[number];
type Locations = Readonly<Record<Uniform, WebGLUniformLocation | null>>;
interface Shading {
  readonly program: WebGLProgram;
  readonly at: Locations;
}

// The part of the view distance a pan covers before a model's visible placements are chosen again.
const PAN_SLACK = 0.018;
// Splitting a model by distance costs a draw call, so it has to save at least this many corners.
const SPLIT_CORNERS = 2100;
// The corners a moving camera's frame adds to the next shadow map.
const BAKE_CORNERS = 6e6;
// What sending one model's placements costs, in corners.
const UPLOAD_CORNERS = 50_000;
// A camera at rest this long lets the bake go on without it.
const REST_MS = 100;

// The shader's `mode`.
const GROUND = 0;
const STRUCTURE = 1;
const TREE_MESH = 2;
const WATER = 3;
const TREE_IMAGE = 4;
const TREE_CAPTURE = 5;
const GRASS = 6;
const BACKDROP = 7;
const WATER_MASK = 8;
const POOL = 9;
const POOL_MASK = 10;

const UNIT = {
  road: 0,
  land: 1,
  shadowMap: 2,
  colour: 3,
  surfaces: 4,
  river: 5,
  leafTex: 6,
  facades: 7,
  roofs: 8,
  props: 9,
  atmosphere: 10,
  backdrop: 11,
  waterMask: 12,
  variation: 13,
  waves: 14,
} as const;

const TILE = 64;
const TURNS = 8;
interface ShadowMap {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
}
interface ShadowWindow {
  readonly x: number;
  readonly y: number;
  readonly span: number;
}

// Project the bounding sphere along the same sun vector as the vertex shader.
function casts(window: ShadowWindow, x: number, y: number, z: number, radius: number): boolean {
  const reach = window.span * 0.5 + radius * 1.4;
  return Math.abs(x + z * 0.93 - window.x) < reach && Math.abs(y + z * 0.58 - window.y) < reach;
}

// Whether a sphere reaches into the view, measured square to the frustum's sides.
function inView(frame: Frame, x: number, y: number, z: number, radius: number): boolean {
  const { right, up, forward, distance } = frame;
  const dx = x - frame.x;
  const dy = y - frame.y;
  const dz = z - frame.z;
  const depth = distance + dx * forward[0] + dy * forward[1] + dz * forward[2];
  if (depth < -radius) return false;
  const rise = 1 / LENS;
  const run = (rise * frame.width) / frame.height;
  return (
    Math.abs(dx * right[0] + dy * right[1]) <= run * depth + radius * Math.sqrt(1 + run * run) &&
    Math.abs(dx * up[0] + dy * up[1] + dz * up[2]) <=
      rise * depth + radius * Math.sqrt(1 + rise * rise)
  );
}

type Sphere = readonly [x: number, y: number, z: number, radius: number];

// The model's own bounds in metres. Its `radius` is padded and centred on the placement's origin.
function sphereOf(vertices: Int16Array): Sphere {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  for (let at = 0; at < vertices.length; at += 6)
    for (let axis = 0; axis < 3; axis++) {
      const value = vertices[at + axis]!;
      if (value < low[axis]!) low[axis] = value;
      if (value > high[axis]!) high[axis] = value;
    }
  const [x, y, z] = low.map((value, axis) => (value + high[axis]!) / 2) as [number, number, number];
  let squared = 0;
  for (let at = 0; at < vertices.length; at += 6)
    squared = Math.max(
      squared,
      (vertices[at]! - x) ** 2 + (vertices[at + 1]! - y) ** 2 + (vertices[at + 2]! - z) ** 2,
    );
  return [x / 100, y / 100, z / 100, Math.sqrt(squared) / 100];
}

// Visibility needs a bound under shear. Mesh detail uses the original longest column.
function placeSphere(
  spheres: Float32Array,
  to: number,
  [x, y, z, radius]: Sphere,
  transforms: Float32Array,
  at: number,
): number {
  const dot = (a: number, b: number) =>
    transforms[at + a]! * transforms[at + b]! +
    transforms[at + a + 1]! * transforms[at + b + 1]! +
    transforms[at + a + 2]! * transforms[at + b + 2]!;
  const xx = dot(0, 0),
    yy = dot(3, 3),
    zz = dot(6, 6);
  const xy = Math.abs(dot(0, 3));
  const xz = Math.abs(dot(0, 6));
  const yz = Math.abs(dot(3, 6));
  const stretch = Math.sqrt(Math.max(xx + xy + xz, yy + xy + yz, zz + xz + yz));
  for (let axis = 0; axis < 3; axis++)
    spheres[to + axis] =
      transforms[at + 9 + axis]! +
      transforms[at + axis]! * x +
      transforms[at + 3 + axis]! * y +
      transforms[at + 6 + axis]! * z;
  // The margin covers rounding to 32 bits.
  spheres[to + 3] = radius * stretch + 0.05;
  return Math.sqrt(Math.max(xx, yy, zz));
}

// Clumps of low plants thin out with distance: the share left out.
function thinning({ tier, radius }: Model, distance: number): number {
  if (tier === 3) return Math.min(0.88, Math.max(0, (distance - 220) / 500));
  return tier === 2 && radius < 6 && distance > 140 ? (distance - 140) / 95 : 0;
}

// Whether a shadow map can stand in for another window while that one is drawn.
const covers = (light: ShadowWindow, { x, y, span }: ShadowWindow): boolean =>
  span > 256 &&
  Math.max(span / light.span, light.span / span) <= 2 &&
  Math.max(Math.abs(x - light.x), Math.abs(y - light.y)) <= span / 2;

// Small cutouts such as flower heads need a tighter bound to hold their silhouettes.
const detailPixels = (model: Model): number => (model.tier === 1 && model.cutout ? 0.45 : 0.75);

interface GpuModel {
  readonly levels: ReturnType<typeof meshLevels>["levels"];
  readonly model: Model;
  readonly wetCorners: number;
  readonly vao: WebGLVertexArrayObject;
  readonly offsets: Array<{ vao: WebGLVertexArrayObject; start: number }>;
  readonly buffers: readonly [WebGLBuffer, WebGLBuffer, WebGLBuffer];
  readonly matrices: WebGLBuffer;
  // The shadow pass has placements of its own, so a bake leaves the view's in place.
  caster: { readonly vao: WebGLVertexArrayObject; readonly matrices: WebGLBuffer } | undefined;
  readonly users: Map<SceneChunk, Float32Array>;
  transforms: Float32Array<ArrayBuffer>;
  scratch: Float32Array<ArrayBuffer>;
  // Each placement's largest scale, and the largest of them.
  scales: Float32Array;
  largest: number;
  readonly sphere: Sphere;
  // The same sphere for each placement: x, y, z and radius.
  spheres: Float32Array;
  // Offsets of visible placements and their mesh levels, as found and as uploaded.
  visible: Uint32Array;
  steps: Uint8Array;
  order: Uint32Array;
  uploaded: number;
  batches: ReadonlyArray<Batch>;
  // Where the camera was when the placements were chosen, and how far it may move from there.
  culled:
    | {
        readonly pose: number;
        readonly x: number;
        readonly y: number;
        readonly z: number;
        readonly slack: number;
        readonly distance: number;
        readonly thin: number;
      }
    | undefined;
  // Spreads the models over the frames of a pan.
  readonly phase: number;
}
interface Batch {
  readonly level: GpuModel["levels"][number];
  readonly start: number;
  readonly count: number;
}
interface GpuMesh {
  readonly vao: WebGLVertexArrayObject;
  readonly buffers: ReadonlyArray<WebGLBuffer>;
  readonly count: number;
  readonly tiles?: ReadonlyArray<GroundTile>;
}
interface GpuTerrain {
  readonly points: WebGLBuffer;
  readonly normals: WebGLBuffer;
}

// A restored context needs the same uploads synchronously, before its chunks can be rebound.
function* landscape(gl: WebGL2RenderingContext, assets: SceneAssets) {
  const { manifest, terrain } = assets;
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  mapTexture(
    gl,
    UNIT.atmosphere,
    assets.atmosphere ? 256 : 1,
    assets.atmosphere ?? new Uint8Array(4),
    true,
  );
  mapTexture(gl, UNIT.road, manifest.overview.roads, assets.roads);
  // Filter the habitat weights separately so adjacent vegetation types blend at a distance.
  const land = new Uint8Array(4 * assets.cover.length);
  let hasGrass = false;
  for (let i = 0; i < assets.cover.length; i++) {
    const value = assets.cover[i]!;
    const type = value >> 4;
    land[4 * i] = (value & 15) * 17;
    if (!type) continue;
    hasGrass = true;
    if (type === 4 || type === 5 || type === 8) land[4 * i + 2] = type === 4 ? 115 : 255;
    else if (type === 6) land[4 * i + 3] = 255;
    else land[4 * i + 1] = type === 1 ? 130 : 255;
  }
  mapTexture(gl, UNIT.land, manifest.overview.cover, land, true);
  yield;
  variationTexture(gl);
  waveMap ??= waveSlopes();
  repeatingTexture(gl, UNIT.waves, 128, waveMap);
  yield;
  mapTexture(
    gl,
    UNIT.river,
    manifest.water ? terrain.cells * terrain.depthSplit + 1 : 1,
    manifest.water ? terrain.depths() : new Uint8Array(1),
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  yield;
  gl.activeTexture(gl.TEXTURE0 + UNIT.colour);
  imageTexture(gl, assets.ground);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  yield;
  const surface = surfaceTexture(gl, assets.surfaces);
  // WebGL needs complete sampler bindings even before the first buildings arrive.
  for (const unit of [UNIT.roofs, UNIT.facades, UNIT.props]) {
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, surface);
  }
  yield;
  const base = terrain.base();
  yield;
  return { hasGrass, base, water: terrain.water() };
}

function restoreLandscape(gl: WebGL2RenderingContext, assets: SceneAssets) {
  const uploads = landscape(gl, assets);
  let step = uploads.next();
  while (!step.done) step = uploads.next();
  return step.value;
}

export async function prepareLandscape(
  gl: WebGL2RenderingContext,
  assets: SceneAssets,
  signal: AbortSignal,
) {
  const uploads = landscape(gl, assets);
  for (;;) {
    signal.throwIfAborted();
    const step = uploads.next();
    if (step.done) return step.value;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
}

type FloorBounds = readonly [number, number, number, number];
export class SceneRenderer {
  creatures: CreatureLayer | undefined;
  #creatureShadow = false;
  updateCreatures(pins: readonly CreaturePin[]): boolean {
    if (!this.creatures?.update(pins)) return false;
    this.#creatureShadow = true;
    return true;
  }
  #bounds: FloorBounds | undefined;
  #opening: { floorZ: number; reveal: number } | undefined;
  readonly #gl: WebGL2RenderingContext;
  readonly #assets: SceneAssets;
  readonly #at: Locations;
  readonly #all: Shading;
  // Draws structures on the screen; shadows and every other mode use the general program.
  readonly #structures: Shading;
  readonly #trees: Shading;
  readonly #sky: Shading;
  readonly #room: Shading;
  readonly #base: GpuTerrain;
  readonly #fires: (frame: Frame) => void;
  readonly #ground = new Map<SceneChunk | undefined, Array<GpuMesh>>();
  readonly #uploaded = new WeakSet<PatchMesh>();
  #sheetsReady = false;
  readonly #models = new Map<number, GpuModel>();
  readonly #placements = new Set<GpuModel>();
  readonly #forest: ReadonlyArray<ForestLayer>;
  readonly #water: GpuMesh | undefined;
  #dungeon: GpuMesh | undefined;
  #lining: GpuMesh | undefined;
  #roomMode = 1;
  // The map in use and the one the next bake fills, over several frames, before they swap.
  readonly #shadow: { readonly maps: [ShadowMap, ShadowMap]; readonly size: number };
  #baked: { readonly key: string; readonly light: ShadowWindow } | undefined;
  #bake:
    | { readonly key: string; readonly light: ShadowWindow; readonly steps: Generator<number> }
    | undefined;
  #stale = false;
  #last: { readonly frame: Frame; readonly seconds: number; readonly at: number } | undefined;
  #resting = 0;
  #present: (() => void) | undefined;
  readonly #images: { readonly framebuffer: WebGLFramebuffer };
  readonly #grass?: {
    patch: Grass;
    vao: WebGLVertexArrayObject;
    instances: WebGLBuffer;
    count: number;
  };
  readonly #wet: WebGLQuery | null;
  readonly #pools: GpuModel[] = [];
  readonly #coverage: Array<{ query: WebGLQuery; visible: boolean | undefined }> = [];
  #still: { width: number; height: number; colour: WebGLTexture; mask: WebGLTexture } | undefined;
  #imageKey: string | undefined;
  // Counts the camera's turns and zooms; a pan keeps the number.
  #pose = 0;
  #poseKey: string | undefined;

  constructor(
    gl: WebGL2RenderingContext,
    assets: SceneAssets,
    small: boolean,
    compiled = compileScene(gl),
    { hasGrass, base, water } = restoreLandscape(gl, assets),
  ) {
    this.#gl = gl;
    this.#assets = assets;
    const { manifest, terrain } = assets;
    const { minX, minY, size } = manifest.world;
    const climate = cloudLayer(manifest.region);
    const alpine = manifest.region === "skellige" || manifest.region === "kaer-morhen";
    const [all, structures, sky, room, trees] = compiled.finish().map((program): Shading => {
      gl.useProgram(program);
      const find = (name: string) => gl.getUniformLocation(program, name);
      const at = Object.fromEntries(UNIFORMS.map((name) => [name, find(name)])) as Record<
        Uniform,
        WebGLUniformLocation | null
      >;
      for (const [name, unit] of Object.entries(UNIT)) gl.uniform1i(find(name), unit);
      gl.uniform1i(find("multisampled"), compiled.multisampled ? 1 : 0);
      gl.uniform3f(find("climate"), ...climate);
      gl.uniform1i(find("alpine"), alpine ? 1 : 0);
      gl.uniform1i(find("localAir"), assets.atmosphere ? 1 : 0);
      gl.uniform4f(at.world, minX, minY, size, terrain.side);
      gl.uniform3f(at.roofTint, ...manifest.materials.roofTint);
      gl.uniform2f(at.roofUnderlay, ...(manifest.materials.roofUnderlay ?? ([0, 0] as const)));
      return { program, at };
    }) as [Shading, Shading, Shading, Shading, Shading];
    this.#room = room;
    this.#sky = sky;
    this.#trees = trees;
    this.#all = all;
    this.#structures = structures;
    this.#at = all.at;
    this.#fires = createFires(gl, manifest.region);
    gl.useProgram(all.program);

    const shadowSize = Math.min(small ? 2048 : 4096, limit(gl, gl.MAX_TEXTURE_SIZE));
    const layers = limit(gl, gl.MAX_ARRAY_TEXTURE_LAYERS);
    const { roof, facade, prop } = manifest.materials;
    for (const { count } of [roof, facade, prop])
      if (count > layers)
        throw new Error(`${count} textures of one size are more than this device holds`);
    if (hasGrass && assets.surfaces.height >= 10 * assets.surfaces.width) {
      const vao = made(gl.createVertexArray());
      gl.bindVertexArray(vao);
      const instances = made(gl.createBuffer());
      gl.bindBuffer(gl.ARRAY_BUFFER, instances);
      floats(gl, 2, 4, 20, 0, 1);
      floats(gl, 3, 1, 20, 16, 1);
      gl.bindVertexArray(null);
      this.#grass = { patch: new Grass(assets), vao, instances, count: 0 };
    }

    const shadowMap = (): ShadowMap => {
      const texture = depthTexture(gl, shadowSize);
      const framebuffer = made(gl.createFramebuffer());
      gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, texture, 0);
      gl.drawBuffers([gl.NONE]);
      gl.readBuffer(gl.NONE);
      return { texture, framebuffer };
    };
    this.#shadow = { maps: [shadowMap(), shadowMap()], size: shadowSize };
    // Stands in until the first swap, as a map cannot be read while it is filled.
    depthTexture(gl, 1);

    this.#images = { framebuffer: made(gl.createFramebuffer()) };
    const depth = made(gl.createRenderbuffer());
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, TURNS * TILE, TILE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#images.framebuffer);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    this.#base = this.#terrain(base);
    this.#ground.set(undefined, this.#coarse(undefined));
    for (const chunk of manifest.chunks) this.#ground.set(chunk, this.#coarse(chunk));
    this.#water =
      water === undefined
        ? undefined
        : this.#indexed(
            {
              points: buffer(gl, water.points),
              normals: buffer(gl, new Int8Array(water.points.length)),
            },
            water.indices,
          );
    this.#wet = this.hasWater ? gl.createQuery() : null;
    this.#forest = assets.species.map((species) => new ForestLayer(gl, species, this.#at));
    gl.enable(gl.DEPTH_TEST);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }

  setHdr(present: (() => void) | undefined): void {
    const gl = this.#gl;
    this.#present = present;
    for (const { program, at } of [
      this.#sky,
      this.#room,
      this.#trees,
      this.#structures,
      this.#all,
    ]) {
      gl.useProgram(program);
      gl.uniform1i(at.hdr, present ? 1 : 0);
    }
    this.#dropWaterCache();
  }

  #terrain({ points, normals }: Mesh): GpuTerrain {
    return { points: buffer(this.#gl, points), normals: buffer(this.#gl, normals) };
  }

  // Keep one index buffer, but group nearby squares so close views can skip distant ground.
  #tiles(indices: Uint32Array, fine: Float32Array): GroundTile[] {
    const {
      terrain,
      manifest: { world },
    } = this.#assets;
    const tile = 16;
    const across = Math.ceil(terrain.cells / tile);
    const edge = terrain.spacing * tile;
    const bins = new Map<number, { count: number; low: number; high: number; cursor: number }>();
    const keys = new Uint32Array(indices.length / 6);
    for (let i = 0; i < indices.length; i += 6) {
      const v = indices[i]!;
      const x = (fine[4 * v]! - world.minX) / edge;
      const y = (fine[4 * v + 1]! - world.minY) / edge;
      const key = Math.floor(x) + across * Math.floor(y);
      keys[i / 6] = key;
      let bin = bins.get(key);
      if (!bin) {
        bin = { count: 0, low: Infinity, high: -Infinity, cursor: 0 };
        bins.set(key, bin);
      }
      bin.count += 6;
      for (let j = i; j < i + 6; j++) {
        const at = indices[j]!;
        const z = fine[4 * at + 2]!;
        bin.low = Math.min(bin.low, z);
        bin.high = Math.max(bin.high, z);
      }
    }
    let start = 0;
    const tiles: GroundTile[] = [];
    for (const [key, bin] of bins.entries()) {
      if (!bin.count) continue;
      const x = world.minX + ((key % across) + 0.5) * edge;
      const y = world.minY + (Math.floor(key / across) + 0.5) * edge;
      const z = (bin.high + bin.low) / 2;
      const radius = Math.hypot(edge / 2, edge / 2, bin.high - z) + terrain.spacing;
      tiles.push({ x, y, z, radius, start, count: bin.count });
      bin.cursor = start;
      start += bin.count;
    }
    if (tiles.length > 1) {
      const source = indices.slice();
      for (let i = 0; i < source.length; i += 6) {
        const bin = bins.get(keys[i / 6]!)!;
        for (let j = 0; j < 6; j++) indices[bin.cursor++] = source[i + j]!;
      }
    }
    return tiles;
  }

  #indexed({ points, normals }: GpuTerrain, indices: Uint32Array, tiles?: GroundTile[]): GpuMesh {
    const gl = this.#gl;
    const vao = made(gl.createVertexArray());
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    floats(gl, 0, 3, 16, 0);
    floats(gl, 3, 1, 16, 12);
    gl.bindBuffer(gl.ARRAY_BUFFER, normals);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 4, gl.BYTE, true, 4, 0);
    const corners = buffer(gl, indices, gl.ELEMENT_ARRAY_BUFFER);
    gl.bindVertexArray(null);
    return { vao, buffers: [corners], count: indices.length, ...(tiles && { tiles }) };
  }

  #coarse(chunk: SceneChunk | undefined): Array<GpuMesh> {
    const { indices, tiles } = this.#assets.terrain.coarse(chunk);
    return indices.length === 0 ? [] : [this.#indexed(this.#base, indices, tiles)];
  }

  #dropGround(chunk: SceneChunk): void {
    const gl = this.#gl;
    for (const { vao, buffers } of this.#ground.get(chunk) ?? []) {
      gl.deleteVertexArray(vao);
      for (const id of buffers) gl.deleteBuffer(id);
    }
  }

  #depths(chunk: SceneChunk): void {
    const { terrain, manifest } = this.#assets;
    const split = terrain.depthSplit;
    if (!manifest.water || split === 1) return;
    const gl = this.#gl;
    const [west, south, east, north] = chunk.cells;
    gl.activeTexture(gl.TEXTURE0 + UNIT.river);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      west * split,
      south * split,
      (east - west) * split + 1,
      (north - south) * split + 1,
      gl.RED,
      gl.UNSIGNED_BYTE,
      terrain.depths(chunk),
    );
  }

  *#uploadSheets() {
    const { manifest, sheets } = this.#assets;
    yield* sheetTexture(this.#gl, UNIT.roofs, manifest.materials.roof.size, sheets.roof);
    yield* sheetTexture(this.#gl, UNIT.facades, manifest.materials.facade.size, sheets.facade);
    yield* sheetTexture(this.#gl, UNIT.props, manifest.materials.prop.size, sheets.prop);
    this.#sheetsReady = true;
  }

  async prepareSheets(signal: AbortSignal): Promise<void> {
    const uploads = this.#uploadSheets();
    while (!signal.aborted && !this.#gl.isContextLost() && !uploads.next().done) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  }

  add(part: LoadedPart): void {
    const { chunk, placed } = part;
    // A restored WebGL context must rebind existing chunks synchronously.
    if (placed.length && !this.#sheetsReady) {
      const uploads = this.#uploadSheets();
      while (!uploads.next().done) continue;
    }
    // The opening chunk is sent again with its models so context restoration has the whole chunk.
    if ("patch" in part && !this.#uploaded.has(part.patch)) {
      const { patch, trees } = part;
      this.#grass?.patch.invalidate();
      this.#dropGround(chunk);
      const meshes = this.#coarse(chunk);
      if (patch.indices.length > 0) {
        this.#depths(chunk);
        const mesh = this.#terrain(patch);
        const fine = this.#indexed(mesh, patch.indices, this.#tiles(patch.indices, patch.points));
        meshes.push({ ...fine, buffers: [...fine.buffers, mesh.points, mesh.normals] });
      }
      this.#ground.set(chunk, meshes);
      for (const [at, layer] of this.#forest.entries()) layer.set(chunk, trees[at]);
      this.#uploaded.add(patch);
    }
    for (const { id, model, matrices } of placed) {
      let gpu = this.#models.get(id);
      // A shared building can arrive through several chunks. Upgrade every instance together.
      if (gpu?.model.preview && !model.preview) {
        const full = this.#model(model);
        for (const [owner, data] of gpu.users) full.users.set(owner, data);
        this.#releaseModel(id, gpu);
        gpu = full;
        this.#models.set(id, gpu);
      }
      if (gpu === undefined) {
        gpu = this.#model(model);
        this.#models.set(id, gpu);
      }
      gpu.users.set(chunk, matrices);
      this.#placements.add(gpu);
    }
    this.#stale = true;
  }

  remove(chunk: SceneChunk): void {
    if (this.#ground.has(chunk)) {
      this.#depths(chunk);
      this.#grass?.patch.invalidate();
      this.#dropGround(chunk);
      this.#ground.set(chunk, this.#coarse(chunk));
      for (const layer of this.#forest) layer.set(chunk, undefined);
    }
    for (const [id, gpu] of this.#models) {
      if (!gpu.users.delete(chunk)) continue;
      if (gpu.users.size > 0) {
        this.#placements.add(gpu);
        continue;
      }
      this.#releaseModel(id, gpu);
    }
    this.#stale = true;
  }

  #releaseModel(id: number, gpu: GpuModel): void {
    this.#placements.delete(gpu);
    this.#gl.deleteVertexArray(gpu.vao);
    for (const entry of gpu.offsets) this.#gl.deleteVertexArray(entry.vao);
    for (const used of gpu.buffers) this.#gl.deleteBuffer(used);
    if (gpu.caster) {
      this.#gl.deleteVertexArray(gpu.caster.vao);
      this.#gl.deleteBuffer(gpu.caster.matrices);
    }
    this.#models.delete(id);
  }

  #model(model: Model): GpuModel {
    const gl = this.#gl;
    gl.bindVertexArray(null);
    const vertices = buffer(gl, model.vertices);
    const { order, wetCorners } = waterFirst(model, this.#assets.terrain.waterSlot);
    const mesh = uploadLevels(
      model,
      order,
      wetCorners,
      this.#assets.manifest.region === "velen-novigrad",
    );
    const indices = buffer(gl, mesh.indices, gl.ELEMENT_ARRAY_BUFFER);
    const matrices = made(gl.createBuffer());
    const buffers = [vertices, indices, matrices] as const;
    const vao = this.#placementArray(buffers, 0);
    gl.bindVertexArray(null);
    return {
      model,
      levels: mesh.levels,
      wetCorners,
      vao,
      matrices,
      caster: undefined,
      offsets: [],
      buffers,
      users: new Map(),
      transforms: new Float32Array(),
      scratch: new Float32Array(),
      scales: new Float32Array(),
      largest: 1,
      sphere: sphereOf(model.vertices),
      spheres: new Float32Array(),
      visible: new Uint32Array(),
      steps: new Uint8Array(),
      order: new Uint32Array(),
      uploaded: 0,
      batches: [],
      culled: undefined,
      phase: 0.4 + 0.6 * ((this.#models.size * 0.618) % 1),
    };
  }

  #place(gpu: GpuModel): void {
    const gl = this.#gl;
    const parts = [...gpu.users.values()];
    gpu.transforms = new Float32Array(parts.reduce((total, part) => total + part.length, 0));
    let at = 0;
    for (const part of parts) {
      gpu.transforms.set(part, at);
      at += part.length;
    }
    gpu.scratch = new Float32Array(gpu.transforms.length);
    const count = gpu.transforms.length / MATRIX;
    gpu.scales = new Float32Array(count);
    gpu.spheres = new Float32Array(4 * count);
    gpu.largest = 0;
    for (let i = 0; i < count; i++) {
      const scale = placeSphere(gpu.spheres, 4 * i, gpu.sphere, gpu.transforms, i * MATRIX);
      gpu.scales[i] = scale;
      gpu.largest = Math.max(gpu.largest, scale);
    }
    gpu.visible = new Uint32Array(count);
    gpu.steps = new Uint8Array(count);
    gpu.order = new Uint32Array(count);
    gpu.uploaded = 0;
    gpu.culled = undefined;
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.matrices);
    gl.bufferData(gl.ARRAY_BUFFER, gpu.transforms.byteLength, gl.DYNAMIC_DRAW);
  }

  #drawGround(frame: Frame, light?: ShadowWindow): void {
    const gl = this.#gl;
    gl.uniform1i(this.#at.mode, GROUND);
    for (const meshes of this.#ground.values())
      for (const { vao, count, tiles } of meshes) {
        gl.bindVertexArray(vao);
        if (!tiles) {
          gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
          continue;
        }
        let start = 0;
        for (const tile of tiles) {
          if (
            light
              ? casts(light, tile.x, tile.y, tile.z, tile.radius)
              : seen(frame, tile.x, tile.y, tile.z, tile.radius) !== undefined
          )
            continue;
          if (tile.start > start)
            gl.drawElements(gl.TRIANGLES, tile.start - start, gl.UNSIGNED_INT, 4 * start);
          start = tile.start + tile.count;
        }
        if (start < count) gl.drawElements(gl.TRIANGLES, count - start, gl.UNSIGNED_INT, 4 * start);
      }
  }

  // Sends the chosen placements, grouped by level, unless the buffer already holds them.
  #upload(gpu: GpuModel, used: number, levels: number): void {
    const { transforms, scratch, visible, steps, order } = gpu;
    let changed = used !== gpu.uploaded;
    let slot = 0;
    for (let level = 0; level < levels; level++)
      for (let i = 0; i < used; i++) {
        if (steps[i] !== level) continue;
        const from = visible[i]!;
        if (order[slot] !== from) {
          order[slot] = from;
          changed = true;
        }
        slot++;
      }
    if (!changed) return;
    for (let i = 0; i < used; i++) {
      const from = order[i]!;
      for (let part = 0; part < MATRIX; part++)
        scratch[i * MATRIX + part] = transforms[from + part]!;
    }
    const gl = this.#gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.matrices);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, scratch, 0, used * MATRIX);
    gpu.uploaded = used;
  }

  // Thin small clumps in a stable order so a whole field never disappears in one frame.
  #cull(gpu: GpuModel, frame: Frame, slack: number, thin: number): void {
    const { model, transforms, scales, spheres, visible, steps, levels } = gpu;
    const { tier, radius } = model;
    const { distance, forward } = frame;
    const reach = radius + slack;
    const farthest =
      slack +
      Math.min(
        (radius * frame.height * LENS) / 2,
        tier === 2 ? 1200 : tier === 1 ? 2500 : Infinity,
      );
    const centimetresPerMetre = (200 * detailPixels(model)) / (this.#gl.canvas.height * LENS);
    const counts = levels.map(() => 0);
    let used = 0;
    for (let at = 0, i = 0; at < transforms.length; at += MATRIX, i++) {
      const x = transforms[at + 9]!,
        y = transforms[at + 10]!,
        z = transforms[at + 11]!;
      if (thin > 0) {
        const rank =
          (Math.imul(Math.round(x * 100), 0x9e3779b1) ^
            Math.imul(Math.round(y * 100), 0x85ebca77)) >>>
          0;
        if (rank < thin * 0x100000000) continue;
      }
      const depth =
        distance +
        (x - frame.x) * forward[0] +
        (y - frame.y) * forward[1] +
        (z - frame.z) * forward[2];
      if (depth > farthest) continue;
      const to = 4 * i;
      if (
        !inView(frame, spheres[to]!, spheres[to + 1]!, spheres[to + 2]!, spheres[to + 3]! + slack)
      )
        continue;
      // Clear the sightline through tall deadwood just as the tree shader does for leafy crowns.
      if (tier === 3 && distance < 49) {
        const h = ((radius - 3) * transforms[at + 8]!) / 2.2;
        const dx = x - frame.x,
          dy = y - frame.y,
          dz = z + h * 0.6 - frame.z;
        const along = dx * frame.forward[0] + dy * frame.forward[1] + dz * frame.forward[2];
        if (along < -1 && dx * dx + dy * dy + dz * dz - along * along < (1.45 + 0.39 * h) ** 2)
          continue;
      }
      let level = 0;
      if (levels.length > 1) {
        const limit = ((depth - reach) / scales[i]!) * centimetresPerMetre;
        while (level + 1 < levels.length && levels[level + 1]!.step <= limit) level++;
      }
      visible[used] = at;
      steps[used++] = level;
      counts[level]!++;
    }
    // A level that saves too little joins the finer one before it.
    const batches: Batch[] = [];
    const joined = levels.map((level, at) => {
      const count = counts[at]!;
      const last = batches.at(-1);
      if (count === 0) return 0;
      if (last && count * (last.level.count - level.count) < SPLIT_CORNERS)
        batches[batches.length - 1] = { ...last, count: last.count + count };
      else batches.push({ level, start: last ? last.start + last.count : 0, count });
      return batches.length - 1;
    });
    if (batches.length > 0) {
      for (let i = 0; i < used; i++) steps[i] = joined[steps[i]!]!;
      this.#upload(gpu, used, batches.length);
    }
    gpu.batches = batches;
  }

  #drawStructures(frame: Frame): void {
    const gl = this.#gl;
    gl.useProgram(this.#structures.program);
    const { distance, width, height } = frame;
    const [x, y, z] = eyeOf(frame);
    const key = [...frame.right, ...frame.up, width, height, gl.canvas.height].join();
    if (key !== this.#poseKey) {
      this.#poseKey = key;
      this.#pose++;
    }
    // With fixed view axes, the same margin bounds any translation of the eye, including zoom.
    const slack = distance >= 49 ? distance * PAN_SLACK : 0;
    let coverage = false;
    this.#pools.length = 0;
    for (const gpu of this.#models.values()) {
      if (!shown(gpu.model.tier, distance)) continue;
      const last = gpu.culled;
      const thin = thinning(gpu.model, distance);
      // A zoom also changes the thinning and, close in, the sightline.
      if (
        last?.pose !== this.#pose ||
        thin !== last.thin ||
        (distance !== last.distance && (slack === 0 || last.slack === 0)) ||
        (x - last.x) ** 2 + (y - last.y) ** 2 + (z - last.z) ** 2 > last.slack * last.slack
      ) {
        this.#cull(gpu, frame, slack, thin);
        gpu.culled = { pose: this.#pose, x, y, z, distance, thin, slack: slack * gpu.phase };
      }
      if (gpu.batches.length === 0) continue;
      if (gpu.wetCorners > 0) this.#pools.push(gpu);
      if (gpu.wetCorners === gpu.model.indices.length) continue;
      // Coverage from alpha delays the depth write, so only textures with holes use it.
      if (gpu.model.cutout !== coverage) {
        coverage = gpu.model.cutout;
        if (coverage) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
        else gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
      }
      for (let i = 0; i < gpu.batches.length; i++) {
        const { level, start, count } = gpu.batches[i]!;
        if (i === 0) gl.bindVertexArray(gpu.vao);
        else this.#bindOffset(gpu, i - 1, start);
        gl.drawElementsInstanced(gl.TRIANGLES, level.count, gl.UNSIGNED_SHORT, level.offset, count);
      }
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.useProgram(this.#all.program);
  }

  #placementArray([vertices, indices, matrices]: GpuModel["buffers"], start: number) {
    const gl = this.#gl;
    const vao = made(gl.createVertexArray());
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    for (let i = 0; i < 2; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.SHORT, false, 12, i * 6);
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices);
    gl.bindBuffer(gl.ARRAY_BUFFER, matrices);
    for (let i = 0; i < 4; i++) floats(gl, 5 + i, 3, 48, 48 * start + 12 * i, 1);
    return vao;
  }

  // WebGL has no first instance. Reuse each batch's pointers until the grouping changes.
  #bindOffset(gpu: GpuModel, index: number, start: number): void {
    const gl = this.#gl;
    const entry = gpu.offsets[index];
    if (!entry) {
      gpu.offsets.push({ vao: this.#placementArray(gpu.buffers, start), start });
      return;
    }
    gl.bindVertexArray(entry.vao);
    if (start === entry.start) return;
    entry.start = start;
    gl.bindBuffer(gl.ARRAY_BUFFER, gpu.matrices);
    for (let column = 0; column < 4; column++)
      gl.vertexAttribPointer(
        5 + column,
        3,
        gl.FLOAT,
        false,
        4 * MATRIX,
        4 * MATRIX * start + 12 * column,
      );
  }

  #caster({ buffers: [vertices, indices] }: GpuModel): NonNullable<GpuModel["caster"]> {
    const matrices = made(this.#gl.createBuffer());
    return { matrices, vao: this.#placementArray([vertices, indices, matrices], 0) };
  }

  *#castStructures(light: ShadowWindow): Generator<number> {
    const gl = this.#gl;
    const texel = (100 * light.span) / this.#shadow.size;
    const closest = closestShadow(light.span);
    for (const gpu of this.#models.values()) {
      const { model, transforms, scratch, spheres } = gpu;
      if (gpu.wetCorners === model.indices.length || !shown(model.tier, closest)) continue;
      let used = 0;
      for (let at = 0, to = 0; at < transforms.length; at += MATRIX, to += 4) {
        if (!casts(light, spheres[to]!, spheres[to + 1]!, spheres[to + 2]!, spheres[to + 3]!))
          continue;
        for (let part = 0; part < MATRIX; part++)
          scratch[used * MATRIX + part] = transforms[at + part]!;
        used++;
      }
      if (used === 0) continue;
      const caster = (gpu.caster ??= this.#caster(gpu));
      gl.bindBuffer(gl.ARRAY_BUFFER, caster.matrices);
      gl.bufferData(gl.ARRAY_BUFFER, scratch, gl.DYNAMIC_DRAW, 0, used * MATRIX);
      const limit = detailPixels(model) * texel;
      let level = gpu.levels[0]!;
      for (const next of gpu.levels) if (next.step * gpu.largest <= limit) level = next;
      gl.uniform1i(this.#at.mode, STRUCTURE);
      gl.bindVertexArray(caster.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, level.count, gl.UNSIGNED_SHORT, level.offset, used);
      yield level.count * used + UPLOAD_CORNERS;
    }
  }

  #drawGrass(frame: Frame, shadow: boolean): void {
    const gl = this.#gl;
    const grass = this.#grass;
    if (grass) {
      const data = grass.patch.update(frame, shadow);
      if (data) {
        gl.bindBuffer(gl.ARRAY_BUFFER, grass.instances);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        grass.count = data.length / 5;
      }
      if (grass.count > 0) {
        gl.uniform1i(this.#at.mode, GRASS);
        gl.bindVertexArray(grass.vao);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, grass.count);
      }
    }
  }

  #shadowWindow({ x, y, z, distance }: Frame): ShadowWindow {
    const { minX, minY, size } = this.#assets.manifest.world;
    const span = shadowSpan(distance, size);
    if (span >= size * 1.1) return { x: minX + size / 2, y: minY + size / 2, span: size * 1.1 };
    // Move the nearby grass and the depth window together so a pan triggers one bake.
    const step = span <= 256 ? 36 : span / 4;
    return {
      x: Math.round((x + 0.93 * z) / step) * step,
      y: Math.round((y + 0.58 * z) / step) * step,
      span,
    };
  }

  *#cast(frame: Frame, light: ShadowWindow): Generator<number> {
    const gl = this.#gl;
    gl.clear(gl.DEPTH_BUFFER_BIT);
    // On steep slopes the far taps of the shadow filter reach past the nearest texel.
    gl.polygonOffset(1.85, 2);
    this.#drawGround(frame, light);
    yield BAKE_CORNERS;
    gl.polygonOffset(0.95, 2);
    yield* this.#castStructures(light);
    if (this.#grass && light.span <= 256) {
      gl.uniform3f(this.#at.eye, frame.x, frame.y, frame.z);
      this.#drawGrass(frame, true);
    }
    for (const layer of this.#forest) yield* layer.cast(light);
  }

  // The spare depth target can hold moving casters between landscape bakes.
  #overlayShadow(frame: Frame): void {
    if (!this.#creatureShadow || this.#bake || !this.#baked) return;
    this.#creatureShadow = false;
    const gl = this.#gl;
    const {
      maps: [front, back],
      size,
    } = this.#shadow;
    gl.activeTexture(gl.TEXTURE0 + UNIT.shadowMap);
    gl.bindTexture(gl.TEXTURE_2D, front.texture);
    if (this.#dungeon || !this.creatures?.hasModels()) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, front.framebuffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, back.framebuffer);
    gl.blitFramebuffer(0, 0, size, size, 0, 0, size, size, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.viewport(0, 0, size, size);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(0.95, 2);
    const { min, max } = this.#assets.manifest.relief;
    this.creatures.draw(frame, false, this.#baked.light, min, max);
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.useProgram(this.#all.program);
    gl.activeTexture(gl.TEXTURE0 + UNIT.shadowMap);
    gl.bindTexture(gl.TEXTURE_2D, back.texture);
  }

  #frameShadow({ at }: Shading, { x, y, span }: ShadowWindow): void {
    const { min, max } = this.#assets.manifest.relief;
    const reach = Math.max(100, (max - min) / 2 + 40);
    this.#gl.uniform4f(at.shadowFrame, x, y, 1 / span, span / this.#shadow.size);
    this.#gl.uniform2f(at.shadowDepth, (min + max) / 2, 0.5 / reach);
  }

  // Draws up to `budget` corners more of the next map, and swaps the maps once it is whole.
  #advanceBake(budget: number): void {
    const bake = this.#bake;
    if (!bake) return;
    const gl = this.#gl;
    const back = this.#shadow.maps[1];
    if (this.#baked && this.creatures) {
      gl.activeTexture(gl.TEXTURE0 + UNIT.shadowMap);
      gl.bindTexture(gl.TEXTURE_2D, this.#shadow.maps[0].texture);
      this.#creatureShadow = true;
    }
    gl.useProgram(this.#all.program);
    this.#frameShadow(this.#all, bake.light);
    gl.bindFramebuffer(gl.FRAMEBUFFER, back.framebuffer);
    gl.viewport(0, 0, this.#shadow.size, this.#shadow.size);
    gl.uniform1i(this.#at.bake, 1);
    // The sun's own axes, which the leaves face while they cast.
    gl.uniform3f(this.#at.R, 0.529, -0.849, 0);
    gl.uniform3f(this.#at.U, 0.572, 0.357, 0.738);
    gl.uniform3f(this.#at.F, 0.627, 0.391, -0.674);
    gl.enable(gl.POLYGON_OFFSET_FILL);
    gl.polygonOffset(0.95, 2);
    gl.activeTexture(gl.TEXTURE0 + UNIT.leafTex);
    let done = false;
    for (let spent = 0; spent < budget && !done;) {
      const step = bake.steps.next();
      if (step.done) done = true;
      else spent += step.value;
    }
    gl.disable(gl.POLYGON_OFFSET_FILL);
    gl.uniform1i(this.#at.bake, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (done) {
      this.#shadow.maps.reverse();
      this.#baked = bake;
      this.#bake = undefined;
      gl.activeTexture(gl.TEXTURE0 + UNIT.shadowMap);
      gl.bindTexture(gl.TEXTURE_2D, back.texture);
      gl.useProgram(this.#structures.program);
      this.#frameShadow(this.#structures, bake.light);
      gl.useProgram(this.#trees.program);
      this.#frameShadow(this.#trees, bake.light);
      gl.useProgram(this.#all.program);
    } else if (this.#baked) this.#frameShadow(this.#all, this.#baked.light);
  }

  // The old map stays in use while it still covers the view, so a pan never waits for a bake.
  #bakeShadow(frame: Frame, whole: boolean): void {
    const light = this.#shadowWindow(frame);
    const key = `${light.x},${light.y},${light.span}`;
    const old = this.#baked;
    if (old?.key === key && !this.#stale) {
      this.#bake = undefined;
      return;
    }
    const start = () => {
      // Until a bake with the new chunks is whole, the old map answers for no window.
      if (this.#stale && this.#baked) this.#baked = { key: "", light: this.#baked.light };
      this.#stale = false;
      this.#bake = { key, light, steps: this.#cast(frame, light) };
    };
    const running = this.#bake;
    // Finish a usable bake during motion. A still frame needs the exact window and latest chunks.
    if (
      !running ||
      (whole && this.#stale) ||
      (running.key !== key && (whole || !covers(running.light, light)))
    )
      start();
    this.#advanceBake(old && covers(old.light, light) && !whole ? BAKE_CORNERS : Infinity);
    if (!this.#bake && this.#baked?.key !== key) start();
  }

  // Finishes the bake after the last frame of a pan, then draws that frame once more.
  readonly #rest = (now: number): void => {
    this.#resting = 0;
    const last = this.#last;
    const gl = this.#gl;
    // isProgram can wait for the GPU. Context loss cancels this renderer's pending frames.
    if (!last || !(this.#bake || this.#stale) || this.#dungeon) return;
    if (now - last.at > REST_MS) {
      if (gl.isContextLost()) return;
      this.#advanceBake(BAKE_CORNERS);
      if (!this.#bake) return this.draw(last.frame, last.seconds);
    }
    this.#resting = requestAnimationFrame(this.#rest);
  };

  // The far trees' eight turns, drawn again only when the camera turns or tilts.
  #captureTrees({ right, forward }: Frame): void {
    const key = [...right, ...forward].join();
    if (key === this.#imageKey) return;
    this.#imageKey = key;
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + UNIT.leafTex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#images.framebuffer);
    gl.viewport(0, 0, TURNS * TILE, TILE);
    gl.clearColor(0, 0, 0, 0);
    gl.uniform1i(this.#at.mode, TREE_CAPTURE);
    for (const layer of this.#forest) layer.capture();
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  setDungeon(
    mesh:
      | (PatchMesh & {
          readonly lining?: PatchMesh;
          readonly descent?: boolean;
          readonly bounds: FloorBounds;
        })
      | undefined,
  ): void {
    this.#bounds = mesh?.bounds;
    this.#roomMode = mesh?.descent ? 4 : 1;
    const gl = this.#gl;
    for (const old of [this.#dungeon, this.#lining]) {
      if (!old) continue;
      gl.deleteVertexArray(old.vao);
      for (const b of old.buffers) gl.deleteBuffer(b);
    }
    const upload = (part: PatchMesh | undefined) => {
      if (!part) return undefined;
      const data = this.#terrain(part);
      const made = this.#indexed(data, part.indices);
      return { ...made, buffers: [...made.buffers, data.points, data.normals] };
    };
    this.#dungeon = upload(mesh);
    this.#creatureShadow = this.creatures !== undefined;
    this.#lining = upload(mesh?.lining);
  }

  drawDungeon(frame: Frame, floorZ: number, actual: boolean, seconds = 0, reveal = 1): void {
    const gl = this.#gl;
    if (!this.#dungeon) return;
    this.#opening = { floorZ, reveal };
    this.#landscape(frame, seconds, false);
    this.#opening = undefined;
    const { program, at } = this.#room;
    gl.useProgram(program);
    // Cut only the projected floor out of the landscape, even when a roof crosses it at a tilt.
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
    gl.uniform1f(at.reveal, reveal);
    gl.uniform3f(at.R, ...frame.right);
    gl.uniform3f(at.U, ...frame.up);
    gl.uniform3f(at.F, ...frame.forward);
    gl.uniform2f(at.lens, (LENS * frame.height) / frame.width, LENS);
    const [x, y, z] = eyeOf(frame);
    gl.uniform3f(at.eye, x, y, z - floorZ);
    const draw = (part: GpuMesh, mode: number) => {
      gl.uniform1i(at.mode, mode);
      gl.bindVertexArray(part.vao);
      gl.drawElements(gl.TRIANGLES, part.count, gl.UNSIGNED_INT, 0);
    };
    if (this.#lining) {
      gl.enable(gl.DEPTH_TEST);
      draw(this.#lining, 3);
      gl.clear(gl.DEPTH_BUFFER_BIT);
    }
    if (!actual) draw(this.#dungeon, 0);
    gl.enable(gl.DEPTH_TEST);
    if (actual) {
      // During a fade, blend only the nearest visible fragment of each passage.
      if (reveal < 1) {
        gl.colorMask(false, false, false, false);
        draw(this.#dungeon, this.#roomMode);
        gl.colorMask(true, true, true, false);
        gl.depthFunc(gl.EQUAL);
      } else gl.disable(gl.BLEND);
      draw(this.#dungeon, this.#roomMode);
      gl.depthFunc(gl.LESS);
    }
    gl.disable(gl.BLEND);
    if (reveal >= 1) this.creatures?.draw(frame, true);
    gl.useProgram(this.#all.program);
    this.#present?.();
  }

  draw(frame: Frame, seconds = 0, cache = false): void {
    this.#landscape(frame, seconds, cache);
    this.#present?.();
  }

  #landscape(frame: Frame, seconds: number, cache: boolean): void {
    const gl = this.#gl;
    // Neighbouring chunks share hundreds of models. Merge each one once per displayed frame.
    for (const gpu of this.#placements) this.#place(gpu);
    this.#placements.clear();
    const { width, height } = gl.canvas;
    this.#last = { frame, seconds, at: performance.now() };
    this.#bakeShadow(frame, cache || this.#dungeon !== undefined);
    this.#overlayShadow(frame);
    if (this.#bake || this.#stale) this.#resting ||= requestAnimationFrame(this.#rest);
    gl.uniform3f(this.#at.R, ...frame.right);
    gl.uniform3f(this.#at.U, ...frame.up);
    gl.uniform3f(this.#at.F, ...frame.forward);
    gl.colorMask(true, true, true, true);
    this.#captureTrees(frame);
    gl.viewport(0, 0, width, height);
    // At low viewing angles the top of the canvas can see beyond the far terrain.
    const sky = Math.max(0, Math.min(1, (frame.forward[2] + 0.92) / 0.42));
    for (const { program, at } of [this.#trees, this.#structures, this.#all]) {
      gl.useProgram(program);
      gl.uniform3f(at.R, ...frame.right);
      gl.uniform3f(at.U, ...frame.up);
      gl.uniform3f(at.F, ...frame.forward);
      gl.uniform3f(at.eye, ...eyeOf(frame));
      gl.uniform2f(at.lens, (LENS * frame.height) / frame.width, LENS);
      gl.uniform1f(at.orbitRadius, frame.distance);
      gl.uniform1f(at.fogStart, Math.max(260, frame.distance * 1.14));
      gl.uniform1f(at.horizon, sky);
      const cut = this.#opening;
      gl.uniform2f(at.opening, cut?.floorZ ?? 0, cut?.reveal ?? 0);
      if (cut && this.#bounds) {
        const [w, s, e, n] = this.#bounds;
        gl.uniform4f(at.passage, (w + e) / 2, (s + n) / 2, (e - w) / 2, (n - s) / 2);
      }
    }
    gl.clearColor(0.095, 0.116, 0.11, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // Float drawing buffers require alpha. Keep the map opaque under cutouts and blended water.
    gl.colorMask(true, true, true, false);
    this.#drawGround(frame);
    if (this.#opening) this.#captureBackdrop();
    this.#drawStructures(frame);
    if (!this.#opening && this.creatures) {
      this.creatures.draw(frame, false);
      gl.useProgram(this.#all.program);
    }
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    this.#drawGrass(frame, false);
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.activeTexture(gl.TEXTURE0 + UNIT.leafTex);
    // Bounded, so small and high-density canvases keep the same tree detail.
    const scale = (LENS / 2) * Math.min(1200, Math.max(760, height));
    gl.useProgram(this.#trees.program);
    for (const layer of this.#forest) layer.draw(frame, scale, this.#trees.at);
    gl.useProgram(this.#all.program);
    for (const layer of this.#forest) layer.far();
    if (sky > 0) {
      const { program, at } = this.#sky;
      gl.useProgram(program);
      gl.uniform3f(at.R, ...frame.right);
      gl.uniform3f(at.U, ...frame.up);
      gl.uniform3f(at.F, ...frame.forward);
      gl.uniform2f(at.lens, (LENS * frame.height) / frame.width, LENS);
      gl.uniform1f(at.horizon, sky);
      gl.uniform3f(at.eye, ...eyeOf(frame));
      gl.bindVertexArray(null);
      gl.depthFunc(gl.LEQUAL);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthFunc(gl.LESS);
      gl.useProgram(this.#all.program);
    }
    if (!this.#opening) {
      this.#fires(frame);
      gl.useProgram(this.#all.program);
    }
    if (!this.#water && !this.#pools.length) return;
    if (cache) {
      this.#captureWater();
      this.#ripple(seconds);
      return;
    }
    if (this.#wet) gl.beginQuery(gl.ANY_SAMPLES_PASSED, this.#wet);
    this.#drawWater(seconds, false);
    if (this.#wet) gl.endQuery(gl.ANY_SAMPLES_PASSED);
  }

  get hasWater(): boolean {
    return this.#water !== undefined || this.#assets.terrain.waterSlot !== undefined;
  }

  get visibleWater(): boolean {
    if (!this.#water && !this.#pools.length) return false;
    const gl = this.#gl;
    if (!this.#wet || !gl.getQueryParameter(this.#wet, gl.QUERY_RESULT_AVAILABLE))
      return this.hasWater;
    return Boolean(gl.getQueryParameter(this.#wet, gl.QUERY_RESULT));
  }

  // A large river mesh can pass the camera test and still be entirely hidden behind a hill.
  #surface(index: number, mask: boolean, cached: boolean, draw: () => void): void {
    if (!this.#pools.length || (!mask && !cached)) return draw();
    const gl = this.#gl;
    let entry = this.#coverage[index];
    if (mask) {
      if (!entry) {
        const query = gl.createQuery();
        if (!query) return draw();
        entry = this.#coverage[index] = { query, visible: undefined };
      }
      entry.visible = undefined;
      gl.beginQuery(gl.ANY_SAMPLES_PASSED, entry.query);
      draw();
      gl.endQuery(gl.ANY_SAMPLES_PASSED);
      return;
    }
    if (!entry) return draw();
    if (entry.visible === undefined && gl.getQueryParameter(entry.query, gl.QUERY_RESULT_AVAILABLE))
      entry.visible = Boolean(gl.getQueryParameter(entry.query, gl.QUERY_RESULT));
    if (entry.visible !== false) draw();
  }

  // The same culled instance buffers draw the water in fountains and modelled rivers.
  #surfaces(mask: boolean, cached = false): void {
    const gl = this.#gl;
    const water = this.#water;
    if (water)
      this.#surface(0, mask, cached, () => {
        gl.uniform1i(this.#at.mode, mask ? WATER_MASK : WATER);
        gl.bindVertexArray(water.vao);
        gl.drawElements(gl.TRIANGLES, water.count, gl.UNSIGNED_INT, 0);
      });
    if (!this.#pools.length) return;
    gl.uniform1i(this.#at.mode, mask ? POOL_MASK : POOL);
    for (const [i, gpu] of this.#pools.entries())
      this.#surface(i + 1, mask, cached, () => {
        gl.bindVertexArray(gpu.vao);
        gl.drawElementsInstanced(gl.TRIANGLES, gpu.wetCorners, gl.UNSIGNED_SHORT, 0, gpu.uploaded);
      });
  }

  #drawWater(seconds: number, cached: boolean): void {
    const gl = this.#gl;
    gl.uniform1i(this.#at.waterOnly, cached ? 1 : 0);
    gl.uniform1f(this.#at.waterTime, seconds);
    gl.enable(gl.BLEND);
    gl.depthMask(false);
    this.#surfaces(false, cached);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
  }

  #dropWaterCache(): void {
    if (!this.#still) return;
    this.#gl.deleteTexture(this.#still.colour);
    this.#gl.deleteTexture(this.#still.mask);
    this.#still = undefined;
  }

  // Both the cutaway and the water cache need a resolved copy of the landscape.
  #captureBackdrop(): void {
    const gl = this.#gl;
    const { width, height } = gl.canvas;
    if (this.#still?.width !== width || this.#still.height !== height) {
      this.#dropWaterCache();
      const make = (unit: number, format: number) => {
        const texture = made(gl.createTexture());
        gl.activeTexture(gl.TEXTURE0 + unit);
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        return texture;
      };
      this.#still = {
        width,
        height,
        colour: make(UNIT.backdrop, this.#present ? gl.RGBA16F : gl.RGB8),
        mask: make(
          UNIT.waterMask,
          this.#assets.terrain.waterSlot === undefined
            ? this.#present
              ? gl.R16F
              : gl.R8
            : this.#present
              ? gl.RG16F
              : gl.RG8,
        ),
      };
    }
    gl.activeTexture(gl.TEXTURE0 + UNIT.backdrop);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
  }

  #captureWater(): void {
    this.#captureBackdrop();
    const gl = this.#gl;
    const { width, height } = gl.canvas;
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    this.#surfaces(true);
    gl.activeTexture(gl.TEXTURE0 + UNIT.waterMask);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, width, height);
  }

  ripple(seconds: number): void {
    if (!this.#still) return;
    this.#ripple(seconds);
    this.#present?.();
  }

  #ripple(seconds: number): void {
    const gl = this.#gl;
    gl.colorMask(true, true, true, true);
    gl.disable(gl.DEPTH_TEST);
    gl.uniform1i(this.#at.mode, BACKDROP);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.colorMask(true, true, true, false);
    this.#drawWater(seconds, true);
    gl.enable(gl.DEPTH_TEST);
  }

  // Frees the memory at once instead of when the canvas is collected.
  dispose(): void {
    cancelAnimationFrame(this.#resting);
    if (!this.#gl.isContextLost()) this.#gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

// Partition only mixed meshes. A river already made entirely of water keeps its index buffer.
export function waterFirst(
  model: Pick<Model, "indices" | "vertices">,
  slot: number | undefined,
): { order: Uint16Array; wetCorners: number } {
  const { vertices, indices } = model;
  if (slot === undefined) return { order: indices, wetCorners: 0 };
  const wet = (at: number) => vertices[6 * indices[at]! + 5] === slot;
  let wetCorners = 0;
  for (let at = 0; at < indices.length; at += 3) if (wet(at)) wetCorners += 3;
  if (wetCorners === 0 || wetCorners === indices.length) return { order: indices, wetCorners };
  const order = new Uint16Array(indices.length);
  let a = 0,
    b = wetCorners;
  for (let at = 0; at < indices.length; at += 3) {
    const water = wet(at);
    const to = water ? a : b;
    for (let k = 0; k < 3; k++) order[to + k] = indices[at + k]!;
    if (water) a += 3;
    else b += 3;
  }
  return { order, wetCorners };
}

// A chunk's trees of one species in a sphere, so that a frame skips those out of view at once.
interface Grove {
  readonly items: Float32Array;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
  readonly tallest: number;
}

function groveOf(items: Float32Array): Grove {
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let tallest = 0;
  for (let at = 0; at < items.length; at += TREE) {
    for (let axis = 0; axis < 3; axis++) {
      low[axis] = Math.min(low[axis]!, items[at + axis]!);
      high[axis] = Math.max(high[axis]!, items[at + axis]!);
    }
    tallest = Math.max(tallest, items[at + 3]!);
  }
  const [x, y, z] = low.map((value, axis) => (value + high[axis]!) / 2) as [number, number, number];
  const radius = Math.hypot(high[0]! - x, high[1]! - y, high[2]! - z) + 2 * tallest;
  return { items, x, y, z, radius, tallest };
}

class ForestLayer {
  readonly #gl: WebGL2RenderingContext;
  readonly #species: Species;
  readonly #at: Locations;
  readonly #leaf: WebGLTexture;
  readonly #image: WebGLTexture;
  readonly #near: TreeBatch;
  readonly #mid: TreeBatch;
  readonly #far: TreeBatch;
  readonly #trees = new Map<SceneChunk, Grove>();

  constructor(gl: WebGL2RenderingContext, species: Species, at: Locations) {
    this.#gl = gl;
    this.#species = species;
    this.#at = at;
    gl.activeTexture(gl.TEXTURE0 + UNIT.leafTex);
    this.#leaf = imageTexture(gl, species.leaf);
    this.#image = made(gl.createTexture());
    gl.bindTexture(gl.TEXTURE_2D, this.#image);
    gl.texStorage2D(gl.TEXTURE_2D, 5, gl.RGBA8, TURNS * TILE, TILE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    this.#near = new TreeBatch(gl, species.near);
    this.#mid = new TreeBatch(gl, species.mid);
    this.#far = new TreeBatch(gl, undefined);
  }

  set(chunk: SceneChunk, trees: Float32Array | undefined): void {
    if (trees === undefined || trees.length === 0) this.#trees.delete(chunk);
    else this.#trees.set(chunk, groveOf(trees));
    let count = TURNS;
    for (const { items } of this.#trees.values()) count += items.length / TREE;
    for (const batch of [this.#near, this.#mid, this.#far]) batch.reserve(count);
  }

  #size(): void {
    this.#gl.uniform2f(this.#at.treeSize, this.#species.height, this.#species.span);
  }

  #meshes(batch: TreeBatch): void {
    this.#gl.uniform1i(this.#at.mode, TREE_MESH);
    this.#gl.bindTexture(this.#gl.TEXTURE_2D, this.#leaf);
    batch.draw();
  }

  *cast(light: ShadowWindow): Generator<number> {
    const batch = this.#mid;
    const send = (): number => {
      this.#size();
      const corners = batch.corners;
      this.#meshes(batch);
      return corners;
    };
    for (const { items } of this.#trees.values()) {
      for (let at = 0; at < items.length; at += TREE)
        if (casts(light, items[at]!, items[at + 1]!, items[at + 2]!, items[at + 3]! * 1.5))
          batch.push(items, at, 1);
      if (batch.corners > BAKE_CORNERS / 4) yield send();
    }
    yield send();
  }

  capture(): void {
    const gl = this.#gl;
    this.#size();
    gl.bindTexture(gl.TEXTURE_2D, this.#leaf);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.#image, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    this.#mid.drawTurns();
    gl.bindTexture(gl.TEXTURE_2D, this.#image);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  draw(frame: Frame, scale: number, at: Locations): void {
    this.#gl.uniform2f(at.treeSize, this.#species.height, this.#species.span);
    const { span } = this.#species;
    for (const { items, x, y, z, radius, tallest } of this.#trees.values()) {
      const middle = seen(frame, x, y, z, radius);
      if (middle === undefined || (tallest * scale) / Math.max(1, middle - radius) < LEAST_PIXELS)
        continue;
      for (let at = 0; at < items.length; at += TREE) {
        const height = items[at + 3]!;
        const depth = seen(
          frame,
          items[at]!,
          items[at + 1]!,
          items[at + 2]! + height * 0.5,
          span * height * 0.5,
        );
        if (depth === undefined) continue;
        const pixels = (height * scale) / Math.max(1, depth);
        if (pixels < LEAST_PIXELS) continue;
        if (pixels >= 86) this.#near.push(items, at, 1);
        else if (pixels > 54) {
          const weight = (pixels - 54) / 32;
          this.#near.push(items, at, weight);
          this.#mid.push(items, at, -weight);
        } else if (pixels >= 35) this.#mid.push(items, at, 1);
        else if (pixels > 18) {
          const weight = (pixels - 18) / 17;
          this.#mid.push(items, at, weight);
          this.#far.push(items, at, -weight);
        } else this.#far.push(items, at, 1);
      }
    }
    this.#gl.bindTexture(this.#gl.TEXTURE_2D, this.#leaf);
    this.#near.draw();
    this.#mid.draw();
  }

  far(): void {
    this.#size();
    this.#gl.uniform1i(this.#at.mode, TREE_IMAGE);
    this.#gl.bindTexture(this.#gl.TEXTURE_2D, this.#image);
    this.#far.draw();
  }
}

// Instances of one tree shape, or of its image without a shape, filled again for every draw.
class TreeBatch {
  readonly #gl: WebGL2RenderingContext;
  readonly #vao: WebGLVertexArrayObject;
  readonly #instances: WebGLBuffer;
  readonly #corners: number;
  #data = new Float32Array();
  #used = 0;

  constructor(gl: WebGL2RenderingContext, shape: TreeShape | undefined) {
    this.#gl = gl;
    this.#corners = shape?.indices.length ?? 0;
    this.#vao = made(gl.createVertexArray());
    gl.bindVertexArray(this.#vao);
    if (shape !== undefined) {
      buffer(gl, shape.vertices);
      for (const [location, offset] of [
        [0, 0],
        [1, 6],
        [4, 12],
      ] as const) {
        gl.enableVertexAttribArray(location);
        gl.vertexAttribPointer(location, 3, gl.HALF_FLOAT, false, 18, offset);
      }
      buffer(gl, shape.indices, gl.ELEMENT_ARRAY_BUFFER);
    }
    this.#instances = made(gl.createBuffer());
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#instances);
    floats(gl, 2, 4, 24, 0, 1);
    floats(gl, 3, 1, 24, 16, 1);
    floats(gl, 9, 1, 24, 20, 1);
    gl.bindVertexArray(null);
    this.reserve(TURNS);
  }

  reserve(count: number): void {
    if (count * TREE_INSTANCE <= this.#data.length) return;
    this.#data = new Float32Array(count * TREE_INSTANCE);
    this.#gl.bindBuffer(this.#gl.ARRAY_BUFFER, this.#instances);
    this.#gl.bufferData(this.#gl.ARRAY_BUFFER, this.#data.byteLength, this.#gl.DYNAMIC_DRAW);
  }

  // Two levels of one tree draw complementary pixels: the finer keeps `fade`, the coarser its negative.
  push(items: Float32Array, at: number, fade: number): void {
    for (let part = 0; part < TREE; part++) this.#data[this.#used++] = items[at + part]!;
    this.#data[this.#used++] = fade;
  }

  get corners(): number {
    return (this.#used / TREE_INSTANCE) * this.#corners;
  }

  drawTurns(): void {
    const gl = this.#gl;
    gl.bindVertexArray(this.#vao);
    gl.drawElementsInstanced(gl.TRIANGLES, this.#corners, gl.UNSIGNED_SHORT, 0, TURNS);
  }

  draw(): void {
    if (this.#used === 0) return;
    const gl = this.#gl;
    const count = this.#used / TREE_INSTANCE;
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#instances);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#data, 0, this.#used);
    if (this.#corners > 0)
      gl.drawElementsInstanced(gl.TRIANGLES, this.#corners, gl.UNSIGNED_SHORT, 0, count);
    else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    this.#used = 0;
  }
}

function made<T>(created: T | null): T {
  if (created === null) throw new Error("the WebGL context is lost");
  return created;
}

const limit = (gl: WebGL2RenderingContext, name: number): number => {
  const value: unknown = gl.getParameter(name);
  return typeof value === "number" ? value : 0;
};

// Submit shaders alongside the downloads. Asking WebGL for link status can block until compilation ends.
export function compileScene(gl: WebGL2RenderingContext) {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const multisampled = gl.getContextAttributes()?.antialias === true;
  const sources = [
    [VERTEX, FRAGMENT],
    [structureSource(VERTEX, multisampled), structureSource(FRAGMENT, multisampled)],
    [SKY_VERTEX, SKY_FRAGMENT],
    [ROOM_VERTEX, ROOM_FRAGMENT],
    [forestSource(VERTEX), forestSource(FRAGMENT)],
  ] as const;
  const started = sources.map(([vertex, fragment]) => {
    const program = made(gl.createProgram());
    const shaders = (
      [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const
    ).map(([type, source]) => {
      const shader = made(gl.createShader(type));
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      return shader;
    });
    gl.linkProgram(program);
    return { program, shaders };
  });
  gl.flush();
  const finish = () =>
    started.map(({ program, shaders }) => {
      if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true)
        throw new Error(
          [
            gl.getProgramInfoLog(program),
            ...shaders.map((shader) => gl.getShaderInfoLog(shader)),
          ].join("\n"),
        );
      return program;
    });
  const wait = async (signal: AbortSignal) => {
    if (!parallel) return;
    for (const { program } of started) {
      while (gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR) === false) {
        signal.throwIfAborted();
        if (gl.isContextLost()) throw new Error("the WebGL context is lost");
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    }
  };
  return { multisampled, finish, wait };
}

function buffer(
  gl: WebGL2RenderingContext,
  data: ArrayBufferView<ArrayBufferLike>,
  target: number = gl.ARRAY_BUFFER,
): WebGLBuffer {
  const id = made(gl.createBuffer());
  gl.bindBuffer(target, id);
  gl.bufferData(target, data as ArrayBufferView<ArrayBuffer>, gl.STATIC_DRAW);
  return id;
}

function floats(
  gl: WebGL2RenderingContext,
  location: number,
  count: number,
  stride: number,
  offset: number,
  divisor = 0,
): void {
  gl.enableVertexAttribArray(location);
  gl.vertexAttribPointer(location, count, gl.FLOAT, false, stride, offset);
  gl.vertexAttribDivisor(location, divisor);
}

function mapTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  side: number,
  data: Uint8Array,
  rgba = false,
): void {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, made(gl.createTexture()));
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    rgba ? gl.RGBA8 : gl.R8,
    side,
    side,
    0,
    rgba ? gl.RGBA : gl.RED,
    gl.UNSIGNED_BYTE,
    data,
  );
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

// A shared mip chain filters out subpixel variation on both ground and water.
function variationTexture(gl: WebGL2RenderingContext): void {
  const bytes = new Uint8Array(256 * 256 * 4);
  let state = 1234567;
  for (let i = 0; i < bytes.length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state >>> 24;
  }
  repeatingTexture(gl, UNIT.variation, 256, bytes);
}

let waveMap: Uint8Array | undefined;
function repeatingTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  side: number,
  bytes: Uint8Array,
): void {
  mapTexture(gl, unit, side, bytes, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
}

// Integer wave vectors make the height and both derivatives continuous across the wrap.
function waveSlopes(): Uint8Array {
  const sine = Float32Array.from({ length: 128 }, (_, i) => Math.sin((i * Math.PI) / 64));
  const buffer = new Float32Array(128 * 128 * 4);
  for (let i = 0; i < 48; i++) {
    const angle = 0.94 * Math.sin(i * 2.4) * Math.cos(i * 0.7);
    const k = 6 + ((i * 17) % 19);
    const dx = Math.round(k * Math.sin(angle)),
      dy = Math.round(k * Math.cos(angle));
    const phase = Math.floor(63 * Math.sin(i * i * 5.6));
    const sx = dx / k,
      sy = dy / k;
    for (let y = 0; y < 128; y++) {
      let a = y * dy + phase;
      for (let x = 0; x < 128; x++, a += dx) {
        const p = 4 * (128 * y + x);
        const slope = sine[(a + 32) & 127]!;
        buffer[p]! += slope * sx;
        buffer[p + 1]! += slope * sy;
        buffer[p + 2]! += sine[a & 127]!;
        buffer[p + 3]! += sine[(a + phase) & 127]!;
      }
    }
  }
  return Uint8Array.from(buffer, (v) => Math.max(0, Math.min(255, Math.round(127.5 + 9 * v))));
}

function depthTexture(gl: WebGL2RenderingContext, side: number): WebGLTexture {
  const id = made(gl.createTexture());
  gl.activeTexture(gl.TEXTURE0 + UNIT.shadowMap);
  gl.bindTexture(gl.TEXTURE_2D, id);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.DEPTH_COMPONENT24,
    side,
    side,
    0,
    gl.DEPTH_COMPONENT,
    gl.UNSIGNED_INT,
    null,
  );
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
  return id;
}

function imageTexture(gl: WebGL2RenderingContext, image: ImageBitmap): WebGLTexture {
  const id = made(gl.createTexture());
  gl.bindTexture(gl.TEXTURE_2D, id);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
  gl.generateMipmap(gl.TEXTURE_2D);
  return id;
}

const mipLevels = (side: number): number => Math.floor(Math.log2(side)) + 1;

function finishSheet(gl: WebGL2RenderingContext): void {
  gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
  gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
}

// One image as wide as a layer, the layers stacked from its top.
function surfaceTexture(gl: WebGL2RenderingContext, image: ImageBitmap): WebGLTexture {
  const side = image.width;
  const texture = made(gl.createTexture());
  gl.activeTexture(gl.TEXTURE0 + UNIT.surfaces);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
  gl.texImage3D(
    gl.TEXTURE_2D_ARRAY,
    0,
    gl.RGBA8,
    side,
    side,
    image.height / side,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    image,
  );
  finishSheet(gl);
  return texture;
}

function* sheetTexture(
  gl: WebGL2RenderingContext,
  unit: number,
  side: number,
  images: ReadonlyArray<ImageBitmap>,
): Generator<void> {
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D_ARRAY, made(gl.createTexture()));
  gl.texStorage3D(
    gl.TEXTURE_2D_ARRAY,
    mipLevels(side),
    gl.RGBA8,
    side,
    side,
    Math.max(1, images.length),
  );
  let start = performance.now();
  for (const [layer, image] of images.entries()) {
    // The map can draw between batches and change the active texture unit.
    if (layer > 0 && (layer % 16 === 0 || performance.now() - start > 4)) {
      yield;
      gl.activeTexture(gl.TEXTURE0 + unit);
      start = performance.now();
    }
    gl.texSubImage3D(
      gl.TEXTURE_2D_ARRAY,
      0,
      0,
      0,
      layer,
      side,
      side,
      1,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      image,
    );
  }
  finishSheet(gl);
  yield;
}
