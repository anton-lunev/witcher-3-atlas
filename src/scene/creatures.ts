import { eyeOf, LENS, type Frame } from "./camera.ts";
import type { LoadedPart } from "./assets.ts";
import type { Dungeon } from "./dungeon.ts";
import { indoorFooting, outdoorFooting } from "./footing.ts";
import { openPack, type Pack } from "./pack.ts";

export interface CreaturePin {
  readonly entry: string;
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

const VERTEX = `#version 300 es
layout(location=0) in vec3 pos;
layout(location=1) in vec3 tex;
layout(location=2) in vec3 normal;
layout(location=3) in vec4 placement;
uniform vec3 eye,R,U,F;
uniform vec2 lens;
uniform vec4 shadow;
uniform float clip;
out vec3 uv;
out float light;
void main(){
 float c=cos(placement.w),s=sin(placement.w);
 mat2 turn=mat2(c,s,-s,c);
 vec3 q=placement.xyz-eye+vec3(turn*pos.xy,pos.z)*.01;
 float d=dot(q,F);
 gl_Position=vec4(dot(q,R)*lens.x,dot(q,U)*lens.y,d*1.000025-clip,d);
 if(shadow.z>0.){
   vec3 p=placement.xyz+vec3(turn*pos.xy,pos.z)*.01;
   gl_Position=vec4((p.xy-shadow.xy+p.z*vec2(.93,.58))*shadow.z,(shadow.w-p.z)*clip,1.);
 }
 uv=vec3(tex.xy/1024.,tex.z);
 vec3 n=vec3(turn*normal.xy,normal.z);
 light=.69+.54*max(0.,dot(n,vec3(-.62,-.4,.67)))+.11*n.z;
 light*=mix(.66,1.,smoothstep(0.,36.,pos.z));
}`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform highp sampler2DArray skins;
in vec3 uv;
in float light;
out vec4 colour;
void main(){
 vec4 texel=texture(skins,uv);
 if(texel.a<.45)discard;
 colour=vec4(texel.rgb*light,1.);
}`;

function shaderProgram(gl: WebGL2RenderingContext) {
  const program = gl.createProgram();
  if (!program) throw Error("Lost context");
  for (const [kind, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(kind);
    if (!shader) throw Error("Lost context");
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  return program;
}

const UNIT = 15;

async function upload(gl: WebGL2RenderingContext, pack: Pack, signal: AbortSignal) {
  const vertices = pack.read("vertices", "i16");
  const indices = pack.read("indices", "u16");
  const normals = pack.read("normals", "i8");
  const count = vertices.length / 6;
  if (
    !count ||
    count * 3 !== normals.length ||
    indices.length % 3 ||
    indices.some((i) => i >= count)
  )
    throw Error("Malformed creature mesh");
  let layers = 0,
    height = 0;
  for (let i = 0; i < vertices.length; i += 6) {
    layers = Math.max(layers, vertices[i + 5]! + 1);
    height = Math.max(height, vertices[i + 2]! * 0.01);
  }
  if (!layers || layers > 16) throw Error("Invalid creature material count");
  const images: ImageBitmap[] = [];
  try {
    for (let i = 0; i < layers; i++) {
      signal.throwIfAborted();
      const bytes = pack.read(String(i), "u8");
      const image = await createImageBitmap(
        new Blob([new Uint8Array(bytes)], { type: "image/webp" }),
        { premultiplyAlpha: "none", colorSpaceConversion: "none" },
      );
      images.push(image);
      if (image.width !== 128 || image.height !== 128)
        throw Error("Invalid creature material size");
    }
    signal.throwIfAborted();
    const vao = gl.createVertexArray(),
      texture = gl.createTexture(),
      instances = gl.createBuffer();
    const points = gl.createBuffer(),
      faces = gl.createBuffer(),
      directions = gl.createBuffer();
    if (!vao || !texture || !instances || !points || !faces || !directions)
      throw Error("Lost context");
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, texture);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 8, gl.RGBA8, 128, 128, layers);
    for (const [i, image] of images.entries())
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        i,
        128,
        128,
        1,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        image,
      );
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, points);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 3, gl.SHORT, false, 12, 0);
    gl.vertexAttribPointer(1, 3, gl.SHORT, false, 12, 6);
    gl.bindBuffer(gl.ARRAY_BUFFER, directions);
    gl.bufferData(gl.ARRAY_BUFFER, normals, gl.STATIC_DRAW);
    gl.vertexAttribPointer(2, 3, gl.BYTE, true, 3, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, instances);
    gl.vertexAttribPointer(3, 4, gl.FLOAT, false, 16, 0);
    gl.vertexAttribDivisor(3, 1);
    for (let i = 0; i < 4; i++) gl.enableVertexAttribArray(i);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, faces);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, texture, instances, height, count: indices.length };
  } finally {
    for (const image of images) image.close();
  }
}
type Mesh = Awaited<ReturnType<typeof upload>>;

export function groupCreatures(pins: readonly CreaturePin[], index: ReadonlyMap<string, string>) {
  const groups = new Map<string, number[]>();
  const seen = new Set<string>();
  for (const { entry, id, x, y, z } of pins) {
    const file = index.get(entry);
    if (!file || seen.has(id)) continue;
    seen.add(id);
    let group = groups.get(file);
    if (!group) {
      group = [];
      groups.set(file, group);
    }
    // A fixed heading per spawn keeps the model still when the map turns.
    group.push(x, y, z, (x * 13.37 + y * 7.19) % (Math.PI * 2));
  }
  return groups;
}

async function download(url: URL, signal: AbortSignal) {
  for (const delay of [0, 300, 1500, 6000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    signal.throwIfAborted();
    try {
      const response = await fetch(url, { signal });
      if (response.ok) return await response.arrayBuffer();
      if (response.status < 500 && response.status !== 429) break;
    } catch {
      signal.throwIfAborted();
    }
  }
  throw Error("Missing creature data");
}

export async function createCreatures(
  gl: WebGL2RenderingContext,
  scene: string,
  signal: AbortSignal,
  invalidate: () => void,
  parts: () => Iterable<LoadedPart> = () => [],
) {
  const base = new URL("../creatures/", new URL(scene, location.href));
  const bytes = await download(new URL("index.json", base), signal);
  const raw: unknown = JSON.parse(new TextDecoder().decode(bytes));
  if (!raw || typeof raw !== "object") throw Error("Invalid creature index");
  const index = new Map<string, string>();
  for (const [entry, file] of Object.entries(raw)) {
    if (typeof file === "string" && /^creature\.[a-f0-9]{16}\.bin$/u.test(file))
      index.set(entry, file);
  }
  signal.throwIfAborted();
  const program = shaderProgram(gl);
  const meshes = new Map<string, Mesh>();
  const requested = new Set<string>();
  let visible: readonly CreaturePin[] = [];
  let batches: Array<{ mesh: Mesh; count: number }> = [];
  let dirty = false;
  const load = async (file: string) => {
    const pack = await openPack(await download(new URL(file, base), signal));
    const mesh = await upload(gl, pack, signal);
    if (signal.aborted) return;
    meshes.set(file, mesh);
    dirty = true;
    invalidate();
  };
  const update = (pins: readonly CreaturePin[]) => {
    if (
      !dirty &&
      visible.length === pins.length &&
      pins.every((pin, i) => {
        const prev = visible[i]!;
        return (
          pin.id === prev.id &&
          pin.entry === prev.entry &&
          pin.x === prev.x &&
          pin.y === prev.y &&
          pin.z === prev.z
        );
      })
    )
      return false;
    const hadModels = batches.length > 0;
    dirty = false;
    visible = pins.slice();
    batches = [];
    for (const [file, placements] of groupCreatures(visible, index)) {
      const mesh = meshes.get(file);
      if (mesh) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.instances);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(placements), gl.DYNAMIC_DRAW);
        batches.push({ mesh, count: placements.length / 4 });
      } else if (!requested.has(file)) {
        requested.add(file);
        // Missing optional packs leave their original pins usable.
        void load(file).catch(() => {});
      }
    }
    return hadModels || batches.length > 0;
  };
  const at = (name: string) => gl.getUniformLocation(program, name);
  const locations = () => ({
    eye: at("eye"),
    R: at("R"),
    U: at("U"),
    F: at("F"),
    lens: at("lens"),
    clip: at("clip"),
    skins: at("skins"),
    shadow: at("shadow"),
  });
  let uniforms: ReturnType<typeof locations> | undefined;
  const draw = (
    frame: Frame,
    inside: boolean,
    light?: { x: number; y: number; span: number },
    min = 0,
    max = 0,
  ) => {
    if (!batches.length) return;
    if (!uniforms) {
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
      uniforms = locations();
    }
    gl.useProgram(program);
    gl.uniform3f(uniforms.eye, ...eyeOf(frame));
    gl.uniform3f(uniforms.R, ...frame.right);
    gl.uniform3f(uniforms.U, ...frame.up);
    gl.uniform3f(uniforms.F, ...frame.forward);
    gl.uniform2f(uniforms.lens, (LENS * frame.height) / frame.width, LENS);
    if (light) {
      gl.uniform4f(uniforms.shadow, light.x, light.y, 2 / light.span, (min + max) / 2);
      gl.uniform1f(uniforms.clip, 1 / Math.max(100, (max - min) / 2 + 40));
    } else {
      gl.uniform4f(uniforms.shadow, 0, 0, 0, 0);
      gl.uniform1f(uniforms.clip, inside ? 0.35 : Math.max(1, frame.distance * 0.008));
    }
    gl.uniform1i(uniforms.skins, UNIT);
    gl.activeTexture(gl.TEXTURE0 + UNIT);
    for (const { mesh, count } of batches) {
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, mesh.texture);
      gl.bindVertexArray(mesh.vao);
      gl.drawElementsInstanced(gl.TRIANGLES, mesh.count, gl.UNSIGNED_SHORT, 0, count);
    }
    gl.bindVertexArray(null);
  };
  const footing = new Map<string, { ground: number; z: number; height: number }>();
  const rooms = new WeakMap<Dungeon, typeof footing>();
  const locate = (
    pin: CreaturePin,
    ground: number,
    floor: Dungeon | undefined,
    authored: number,
  ) => {
    const height = meshes.get(index.get(pin.entry) ?? "")?.height;
    if (height === undefined) return undefined;
    let cache = footing;
    if (floor) {
      cache = rooms.get(floor) ?? new Map();
      rooms.set(floor, cache);
    }
    const previous = cache.get(pin.id);
    if (previous?.height === height && (floor || previous.ground === ground)) return previous;
    const { x, y, z } = pin;
    const support = floor
      ? indoorFooting(x, y, z, floor.mesh)
      : outdoorFooting(x, y, z, height, parts(), authored);
    const result = { ground, z: support, height };
    cache.set(pin.id, result);
    return result;
  };
  return {
    draw,
    update,
    locate,
    hasModels: () => batches.length > 0,
    height: (entry: string) => meshes.get(index.get(entry) ?? "")?.height,
  };
}
export type CreatureLayer = Awaited<ReturnType<typeof createCreatures>>;
