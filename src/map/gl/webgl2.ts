import {
  type BufferKind,
  type Draw,
  type GpuBuffer,
  type GpuMask,
  type GpuTexture,
  mipBytes,
  GLIDE_STRIDE,
  LINE_FLOATS,
  MASK_WIDTH,
  MASK_GLIDE,
  MASK_FADE,
  MAX_PAGES,
  PAGE_SIZE,
  RING_FLOATS,
  type PictureDraw,
  type SpriteBackend,
  STATIC_STRIDE,
  type TexelSource,
  type ViewUniforms,
} from "./backend.ts";

const VIEW = `
uniform vec2 u_centre;
uniform float u_res;
uniform vec2 u_rot;
uniform vec2 u_size;
uniform float u_pr;
uniform float u_opacity;
vec2 toDevice(vec2 world) {
  vec2 d = world - u_centre;
  vec2 r = vec2(u_rot.x * d.x + u_rot.y * d.y, -u_rot.y * d.x + u_rot.x * d.y);
  return u_size * 0.5 + vec2(r.x, -r.y) / u_res * u_pr;
}
vec4 toClip(vec2 p) {
  return vec4(p.x / u_size.x * 2.0 - 1.0, 1.0 - p.y / u_size.y * 2.0, 0.0, 1.0);
}`;

// u_t is the glide's eased progress, worked out on the CPU, so the shader holds no clock. At rest
// OpenLayers rounds a sprite's corner to the device pixel, and moving it does not.
const SPRITE_VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec2 to;
layout(location = 2) in vec2 from;
layout(location = 3) in vec2 offset;
layout(location = 4) in vec2 size;
layout(location = 5) in vec2 texel;
layout(location = 6) in uint owner;
layout(location = 7) in float alpha;
layout(location = 8) in float page;
${VIEW}
uniform float u_t;
uniform float u_snap;
uniform float u_masked;
uniform float u_glideHides;
uniform float u_fade;
uniform highp sampler2D u_mask;
out vec2 v_uv;
out float v_alpha;
flat out int v_page;
void main() {
  vec2 corner0 = toDevice(mix(from, to, u_t)) + offset;
  if (u_snap > 0.5) corner0 = floor(corner0 + 0.5);
  bool hidden = false;
  float fade = u_fade;
  if (u_masked > 0.5) {
    int o = int(owner);
    float m = texelFetch(u_mask, ivec2(o % ${MASK_WIDTH}, o / ${MASK_WIDTH}), 0).r;
    int flag = int(m * 255.0 + 0.5);
    hidden = flag > ${MASK_GLIDE} || (flag == ${MASK_GLIDE} && u_glideHides > 0.5);
    fade = flag >= ${MASK_FADE} && flag < ${MASK_GLIDE}
      ? min(1.0, u_fade + float(flag - ${MASK_FADE}) / ${MASK_GLIDE - MASK_FADE}.0) : 1.0;
  }
  gl_Position = hidden ? vec4(2.0, 2.0, 2.0, 1.0) : toClip(corner0 + corner * size);
  v_uv = (texel + corner * size) / PAGE_SIDE;
  v_alpha = alpha * u_opacity * fade;
  v_page = int(page + 0.5);
}`;

const SPRITE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
in float v_alpha;
flat in int v_page;
uniform sampler2D u_page0;
uniform sampler2D u_page1;
uniform sampler2D u_page2;
uniform sampler2D u_page3;
out vec4 colour;
void main() {
  vec4 texel = v_page == 0 ? textureLod(u_page0, v_uv, 0.0)
    : v_page == 1 ? textureLod(u_page1, v_uv, 0.0)
    : v_page == 2 ? textureLod(u_page2, v_uv, 0.0)
    : textureLod(u_page3, v_uv, 0.0);
  colour = texel * v_alpha;
}`;

// A round-capped stroke as a distance field: a spread's leader lines and their dots.
const LINE_VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec4 segment;
layout(location = 2) in float half_width;
layout(location = 3) in vec4 rgba;
${VIEW}
out vec2 v_p;
flat out vec2 v_a;
flat out vec2 v_b;
flat out float v_half;
flat out vec4 v_rgba;
void main() {
  vec2 a = toDevice(segment.xy);
  vec2 b = toDevice(segment.zw);
  vec2 along = b - a;
  vec2 t = length(along) < 1e-3 ? vec2(1.0, 0.0) : normalize(along);
  vec2 n = vec2(-t.y, t.x);
  float e = half_width + 1.0;
  vec2 p = mix(a - t * e, b + t * e, corner.x) + n * mix(-e, e, corner.y);
  gl_Position = toClip(p);
  v_p = p;
  v_a = a;
  v_b = b;
  v_half = half_width;
  v_rgba = rgba * u_opacity;
}`;

const LINE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_p;
flat in vec2 v_a;
flat in vec2 v_b;
flat in float v_half;
flat in vec4 v_rgba;
out vec4 colour;
void main() {
  vec2 ab = v_b - v_a;
  float k = dot(ab, ab) < 1e-6 ? 0.0 : clamp(dot(v_p - v_a, ab) / dot(ab, ab), 0.0, 1.0);
  float d = distance(v_p, v_a + ab * k);
  colour = v_rgba * clamp(v_half + 0.5 - d, 0.0, 1.0);
}`;

// A quest area's circle as a distance field: its radius in map units, so a zoom only changes the
// uniforms. A dashed line follows canvas lineDash with round caps, from angle 0 anticlockwise, as
// OpenLayers' executor strokes a circle.
const RING_VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
layout(location = 1) in vec3 circle;
layout(location = 2) in float half_width;
layout(location = 3) in vec2 dash;
layout(location = 4) in vec4 rgba;
${VIEW}
out vec2 v_p;
flat out vec2 v_c;
flat out float v_r;
flat out float v_half;
flat out vec2 v_dash;
flat out vec4 v_rgba;
void main() {
  vec2 c = toDevice(circle.xy);
  float r = circle.z / u_res * u_pr;
  float e = r + max(half_width, 0.0) + 1.0;
  vec2 p = c + (corner * 2.0 - 1.0) * e;
  gl_Position = toClip(p);
  v_p = p;
  v_c = c;
  v_r = r;
  v_half = half_width;
  v_dash = dash;
  v_rgba = rgba * u_opacity;
}`;

const RING_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_p;
flat in vec2 v_c;
flat in float v_r;
flat in float v_half;
flat in vec2 v_dash;
flat in vec4 v_rgba;
out vec4 colour;
const float TAU = 6.283185307179586;
vec2 onCircle(float s) {
  float a = s / max(v_r, 1e-3);
  return v_c + v_r * vec2(cos(a), -sin(a));
}
void main() {
  vec2 d = v_p - v_c;
  float dist = length(d);
  if (v_half <= 0.0) {
    colour = v_rgba * clamp(v_r + 0.5 - dist, 0.0, 1.0);
    return;
  }
  float off = abs(dist - v_r);
  float period = v_dash.x + v_dash.y;
  if (v_dash.y > 0.0 && period > 0.0) {
    float angle = atan(-d.y, d.x);
    if (angle < 0.0) angle += TAU;
    float s = angle * v_r;
    float local = mod(s, period);
    if (local > v_dash.x) {
      // In a gap: the nearer round cap, of the dash before or the next; past the end, the first.
      float before = s - (local - v_dash.x);
      float next = min(s + period - local, TAU * v_r);
      off = min(distance(v_p, onCircle(before)), distance(v_p, onCircle(next)));
    }
  }
  colour = v_rgba * clamp(v_half + 0.5 - off, 0.0, 1.0);
}`;

// A picture's corners as OpenLayers' executor places a rotated icon: the top left rounded to the
// device pixel at rest, then turned round the unrounded centre.
const PICTURE_VERTEX = `#version 300 es
layout(location = 0) in vec2 corner;
${VIEW}
uniform vec2 u_at;
uniform vec2 u_extent;
uniform vec2 u_turn;
uniform float u_snap;
out vec2 v_uv;
void main() {
  vec2 centre = toDevice(u_at);
  vec2 topLeft = centre - u_extent * 0.5;
  if (u_snap > 0.5) topLeft = floor(topLeft + 0.5);
  vec2 d = topLeft + corner * u_extent - centre;
  gl_Position = toClip(centre + vec2(u_turn.x * d.x - u_turn.y * d.y, u_turn.y * d.x + u_turn.x * d.y));
  v_uv = corner;
}`;

// A half-level bias keeps outlines close to canvas downscaling.
const PICTURE_FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_picture;
uniform float u_opacity;
out vec4 colour;
void main() {
  colour = texture(u_picture, v_uv, -0.5) * u_opacity;
}`;

const COMPOSITE_VERTEX = `#version 300 es
void main() {
  vec2 xy = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  gl_Position = vec4(xy * 2.0 - 1.0, 0.0, 1.0);
}`;

const COMPOSITE_FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D u_layer;
uniform float u_opacity;
out vec4 colour;
void main() {
  colour = texelFetch(u_layer, ivec2(gl_FragCoord.xy), 0) * u_opacity;
}`;

const UNIFORMS = [
  "u_centre",
  "u_res",
  "u_rot",
  "u_size",
  "u_pr",
  "u_opacity",
  "u_t",
  "u_snap",
  "u_masked",
  "u_glideHides",
  "u_fade",
  "u_at",
  "u_extent",
  "u_turn",
] as const;

type Locations = Record<(typeof UNIFORMS)[number], WebGLUniformLocation | null>;

interface Program {
  readonly program: WebGLProgram;
  readonly at: Locations;
}

interface Surface {
  readonly texture: WebGLTexture;
  readonly framebuffer: WebGLFramebuffer;
  readonly width: number;
  readonly height: number;
}

interface Context {
  readonly composite: Program;
  surface?: Surface | undefined;
  readonly sprites: Program;
  readonly lines: Program;
  readonly rings: Program;
  readonly pictures: Program;
  readonly quad: WebGLBuffer;
  readonly pages: Array<WebGLTexture>;
  // Bound where a page or the mask is missing, so every sampler has a complete texture.
  readonly blank: WebGLTexture;
}

class Buffer implements GpuBuffer {
  readonly kind: BufferKind;
  readonly count: number;
  readonly bytes: number;
  readonly generation: number;
  readonly buffer: WebGLBuffer;
  readonly vao: WebGLVertexArrayObject;
  // The first instance the VAO's pointers start at.
  first = 0;

  constructor(
    kind: BufferKind,
    count: number,
    bytes: number,
    generation: number,
    buffer: WebGLBuffer,
    vao: WebGLVertexArrayObject,
  ) {
    this.kind = kind;
    this.count = count;
    this.bytes = bytes;
    this.generation = generation;
    this.buffer = buffer;
    this.vao = vao;
  }
}

class Texture implements GpuTexture {
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
  readonly generation: number;
  readonly texture: WebGLTexture;

  constructor(
    width: number,
    height: number,
    bytes: number,
    generation: number,
    texture: WebGLTexture,
  ) {
    this.width = width;
    this.height = height;
    this.bytes = bytes;
    this.generation = generation;
    this.texture = texture;
  }
}

class Mask implements GpuMask {
  owners = 0;
  texture: WebGLTexture | undefined;
  rows = 0;
  readonly generation: number;

  constructor(generation: number) {
    this.generation = generation;
  }
}

const isPicture = (draw: Draw | PictureDraw): draw is PictureDraw => "texture" in draw;

export class WebGl2Backend implements SpriteBackend {
  readonly canvas: HTMLCanvasElement;
  generation = 0;
  readonly #gl: WebGL2RenderingContext;
  #context: Context | undefined;
  #lost = false;
  readonly #onLost: () => void;
  readonly #onRestored: () => void;

  readonly pageSize: number;

  constructor(onLost: () => void, onRestored: () => void, pageSize = PAGE_SIZE) {
    this.pageSize = pageSize;
    this.canvas = document.createElement("canvas");
    this.canvas.style.position = "absolute";
    this.canvas.style.left = "0";
    this.canvas.style.top = "0";
    this.canvas.style.pointerEvents = "none";
    const gl = this.canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (gl === null) throw new Error("no WebGL2");
    this.#gl = gl;
    this.#onLost = onLost;
    this.#onRestored = onRestored;
    try {
      this.#context = this.#setUp();
    } catch (error) {
      this.dispose();
      throw error;
    }
    this.canvas.addEventListener("webglcontextlost", this.#lose);
    this.canvas.addEventListener("webglcontextrestored", this.#restore);
  }

  readonly #lose = (event: Event): void => {
    // Without preventDefault the browser never restores the context.
    event.preventDefault();
    this.#lost = true;
    this.#context = undefined;
    this.#onLost();
  };

  readonly #restore = (): void => {
    try {
      this.#context = this.#setUp();
    } catch {
      // A failed restore leaves the canvas fallback in charge.
      return;
    }
    this.#lost = false;
    this.generation += 1;
    this.#onRestored();
  };

  #setUp(): Context {
    const gl = this.#gl;
    const quad = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const made: Array<Program> = [];
    try {
      const sprites = this.#program(SPRITE_VERTEX, SPRITE_FRAGMENT);
      made.push(sprites);
      const lines = this.#program(LINE_VERTEX, LINE_FRAGMENT);
      made.push(lines);
      const rings = this.#program(RING_VERTEX, RING_FRAGMENT);
      made.push(rings);
      const composite = this.#program(COMPOSITE_VERTEX, COMPOSITE_FRAGMENT);
      made.push(composite);
      const pictures = this.#program(PICTURE_VERTEX, PICTURE_FRAGMENT);
      made.push(pictures);
      gl.useProgram(pictures.program);
      gl.uniform1i(gl.getUniformLocation(pictures.program, "u_picture"), MAX_PAGES);
      gl.useProgram(composite.program);
      gl.uniform1i(gl.getUniformLocation(composite.program, "u_layer"), MAX_PAGES + 1);
      gl.useProgram(sprites.program);
      for (let page = 0; page < MAX_PAGES; page++)
        gl.uniform1i(gl.getUniformLocation(sprites.program, `u_page${page}`), page);
      gl.uniform1i(gl.getUniformLocation(sprites.program, "u_mask"), MAX_PAGES);
      const blank = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, blank);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        1,
        1,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        new Uint8Array(4),
      );
      this.#parameters(gl.NEAREST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      return { sprites, lines, rings, pictures, composite, quad, pages: [], blank };
    } catch (error) {
      gl.useProgram(null);
      gl.deleteBuffer(quad);
      for (const { program } of made) gl.deleteProgram(program);
      throw error;
    }
  }

  #parameters(filter: number): void {
    const gl = this.#gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  #program(vertex: string, fragment: string): Program {
    const gl = this.#gl;
    const program = gl.createProgram();
    try {
      for (const [type, text] of [
        [gl.VERTEX_SHADER, vertex],
        [gl.FRAGMENT_SHADER, fragment],
      ] as const) {
        const shader = gl.createShader(type);
        if (shader === null) throw new Error("no shader");
        try {
          // The atlas page's side, which differs between backends.
          gl.shaderSource(shader, text.replace("\n", `\n#define PAGE_SIDE ${this.pageSize}.0\n`));
          gl.compileShader(shader);
          if (gl.getShaderParameter(shader, gl.COMPILE_STATUS) !== true && !gl.isContextLost())
            throw new Error(gl.getShaderInfoLog(shader) ?? "a shader did not compile");
          gl.attachShader(program, shader);
        } finally {
          gl.deleteShader(shader);
        }
      }
      gl.linkProgram(program);
      if (gl.getProgramParameter(program, gl.LINK_STATUS) !== true && !gl.isContextLost())
        throw new Error(gl.getProgramInfoLog(program) ?? "a program did not link");
      const at = Object.fromEntries(
        UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)]),
      ) as Locations;
      return { program, at };
    } catch (error) {
      gl.deleteProgram(program);
      throw error;
    }
  }

  clearPages(): void {
    const pages = this.#context?.pages;
    if (pages !== undefined) for (const texture of pages.splice(0)) this.#gl.deleteTexture(texture);
  }

  writeAtlas(page: number, x: number, y: number, source: TexelSource): void {
    const context = this.#context;
    if (context === undefined) return;
    const gl = this.#gl;
    let texture = context.pages[page];
    if (texture === undefined) {
      texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, this.pageSize, this.pageSize);
      this.#parameters(gl.LINEAR);
      context.pages[page] = texture;
    }
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  createBuffer(kind: BufferKind, data: Uint8Array, count: number): GpuBuffer {
    const gl = this.#gl;
    const context = this.#context;
    const buffer = gl.createBuffer();
    const vao = gl.createVertexArray();
    if (context !== undefined) {
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, context.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      this.#pointers(kind, 0);
      gl.bindVertexArray(null);
    }
    const made = new Buffer(kind, count, data.byteLength, this.generation, buffer, vao);
    if (kind !== "line" && kind !== "ring") window.__atlasPopIn?.gl?.upload(made, data);
    return made;
  }

  // The instance attributes of the bound VAO and buffer, from instance `first` on: WebGL2 has no
  // base instance, so a run of a buffer is drawn by moving its pointers.
  #pointers(kind: BufferKind, first: number): void {
    const gl = this.#gl;
    if (kind === "ring") {
      const stride = RING_FLOATS * 4;
      const at = first * stride;
      this.#attribute(1, 3, gl.FLOAT, false, stride, at);
      this.#attribute(2, 1, gl.FLOAT, false, stride, at + 12);
      this.#attribute(3, 2, gl.FLOAT, false, stride, at + 16);
      this.#attribute(4, 4, gl.FLOAT, false, stride, at + 24);
      return;
    }
    if (kind === "line") {
      const stride = LINE_FLOATS * 4;
      const at = first * stride;
      this.#attribute(1, 4, gl.FLOAT, false, stride, at);
      this.#attribute(2, 1, gl.FLOAT, false, stride, at + 16);
      this.#attribute(3, 4, gl.FLOAT, false, stride, at + 20);
      return;
    }
    const stride = kind === "glide" ? GLIDE_STRIDE : STATIC_STRIDE;
    const at = first * stride;
    this.#attribute(1, 2, gl.FLOAT, false, stride, at);
    // A sprite at rest glides from where it is.
    this.#attribute(2, 2, gl.FLOAT, false, stride, at + (kind === "glide" ? STATIC_STRIDE : 0));
    this.#attribute(3, 2, gl.FLOAT, false, stride, at + 8);
    this.#attribute(4, 2, gl.UNSIGNED_SHORT, false, stride, at + 16);
    this.#attribute(5, 2, gl.UNSIGNED_SHORT, false, stride, at + 20);
    gl.enableVertexAttribArray(6);
    gl.vertexAttribIPointer(6, 1, gl.UNSIGNED_INT, stride, at + 24);
    gl.vertexAttribDivisor(6, 1);
    this.#attribute(7, 1, gl.UNSIGNED_BYTE, true, stride, at + 28);
    this.#attribute(8, 1, gl.UNSIGNED_BYTE, false, stride, at + 29);
  }

  #attribute(
    location: number,
    size: number,
    type: number,
    normalized: boolean,
    stride: number,
    offset: number,
  ): void {
    const gl = this.#gl;
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, size, type, normalized, stride, offset);
    gl.vertexAttribDivisor(location, 1);
  }

  deleteBuffer(buffer: GpuBuffer): void {
    if (!(buffer instanceof Buffer) || buffer.generation !== this.generation || this.#lost) return;
    this.#gl.deleteBuffer(buffer.buffer);
    this.#gl.deleteVertexArray(buffer.vao);
  }

  createTexture(width: number, height: number): GpuTexture | undefined {
    if (this.#context === undefined || this.#lost) return undefined;
    const gl = this.#gl;
    if (width <= 0 || height <= 0) return undefined;
    const levels = Math.floor(Math.log2(Math.max(width, height))) + 1;
    const texture = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + MAX_PAGES);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, levels, gl.RGBA8, width, height);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindTexture(gl.TEXTURE_2D, null);
    return new Texture(width, height, mipBytes(width, height), this.generation, texture);
  }

  uploadRows(texture: GpuTexture, source: TexelSource, first: number, rows: number): void {
    if (!(texture instanceof Texture) || texture.generation !== this.generation || this.#lost)
      return;
    const gl = this.#gl;
    gl.activeTexture(gl.TEXTURE0 + MAX_PAGES);
    gl.bindTexture(gl.TEXTURE_2D, texture.texture);
    // ImageBitmap ignores the premultiply flag, so it is decoded premultiplied.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, first);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      first,
      texture.width,
      rows,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      source,
    );
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (first + rows === texture.height) gl.generateMipmap(gl.TEXTURE_2D);
    gl.bindTexture(gl.TEXTURE_2D, null);
  }

  deleteTexture(texture: GpuTexture): void {
    if (!(texture instanceof Texture) || texture.generation !== this.generation || this.#lost)
      return;
    this.#gl.deleteTexture(texture.texture);
  }

  createMask(): GpuMask {
    return new Mask(this.generation);
  }

  writeMask(mask: GpuMask, flags: Uint8Array): void {
    if (!(mask instanceof Mask) || mask.generation !== this.generation || this.#lost) return;
    const gl = this.#gl;
    const rows = Math.max(1, Math.ceil(flags.length / MASK_WIDTH));
    if (mask.texture === undefined || mask.rows < rows) {
      if (mask.texture !== undefined) gl.deleteTexture(mask.texture);
      mask.texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, mask.texture);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, MASK_WIDTH, rows);
      this.#parameters(gl.NEAREST);
      mask.rows = rows;
    }
    let rowsOf = flags;
    if (flags.length !== rows * MASK_WIDTH) {
      rowsOf = new Uint8Array(rows * MASK_WIDTH);
      rowsOf.set(flags);
    }
    gl.bindTexture(gl.TEXTURE_2D, mask.texture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, MASK_WIDTH, rows, gl.RED, gl.UNSIGNED_BYTE, rowsOf);
    mask.owners = flags.length;
    window.__atlasPopIn?.gl?.mask(mask, flags);
  }

  deleteMask(mask: GpuMask): void {
    if (!(mask instanceof Mask) || mask.generation !== this.generation || this.#lost) return;
    if (mask.texture !== undefined) this.#gl.deleteTexture(mask.texture);
    mask.texture = undefined;
    mask.rows = 0;
  }

  #releaseSurface(context: Context): void {
    if (!context.surface) return;
    this.#gl.deleteTexture(context.surface.texture);
    this.#gl.deleteFramebuffer(context.surface.framebuffer);
    context.surface = undefined;
  }

  #surface(context: Context): Surface {
    const gl = this.#gl;
    const { width, height } = this.canvas;
    if (context.surface?.width === width && context.surface.height === height)
      return context.surface;
    this.#releaseSurface(context);
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, width, height);
    this.#parameters(gl.NEAREST);
    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    context.surface = { width, height, texture, framebuffer };
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("cannot composite a dimmed pin layer");
    return context.surface;
  }

  draw(view: ViewUniforms, draws: ReadonlyArray<Draw | PictureDraw>): void {
    const context = this.#context;
    if (context === undefined || this.#lost) return;
    const gl = this.#gl;
    const { canvas } = this;
    if (canvas.width !== view.width || canvas.height !== view.height) {
      canvas.width = view.width;
      canvas.height = view.height;
    }
    const cssWidth = `${view.width / view.pixelRatio}px`;
    const cssHeight = `${view.height / view.pixelRatio}px`;
    if (canvas.style.width !== cssWidth) canvas.style.width = cssWidth;
    if (canvas.style.height !== cssHeight) canvas.style.height = cssHeight;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    for (let page = 0; page < MAX_PAGES; page++) {
      gl.activeTexture(gl.TEXTURE0 + page);
      gl.bindTexture(gl.TEXTURE_2D, context.pages[page] ?? context.blank);
    }
    gl.activeTexture(gl.TEXTURE0 + MAX_PAGES);
    let program: Program | undefined;
    let group: Draw | undefined;
    const composite = () => {
      if (!group || !context.surface) return;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.activeTexture(gl.TEXTURE0 + MAX_PAGES + 1);
      gl.bindTexture(gl.TEXTURE_2D, context.surface.texture);
      gl.bindVertexArray(null);
      gl.useProgram(context.composite.program);
      gl.uniform1f(context.composite.at.u_opacity, group.opacity);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0 + MAX_PAGES);
      program = undefined;
      group = undefined;
    };
    if (context.surface && !draws.some((draw) => !isPicture(draw) && draw.composite !== undefined))
      this.#releaseSurface(context);
    for (const draw of draws) {
      if (isPicture(draw)) {
        program = this.#picture(context, view, draw, program);
        continue;
      }
      const { buffer } = draw;
      if (!(buffer instanceof Buffer) || buffer.generation !== this.generation) continue;
      const first = draw.first ?? 0;
      const count = draw.count ?? buffer.count - first;
      if (count <= 0) continue;
      if (draw.composite !== group?.composite) {
        composite();
        if (draw.composite !== undefined) {
          group = draw;
          const surface = this.#surface(context);
          gl.bindFramebuffer(gl.FRAMEBUFFER, surface.framebuffer);
          gl.clear(gl.COLOR_BUFFER_BIT);
        }
      }
      const wanted =
        buffer.kind === "line"
          ? context.lines
          : buffer.kind === "ring"
            ? context.rings
            : context.sprites;
      if (wanted !== program) {
        program = wanted;
        gl.useProgram(program.program);
        this.#view(program.at, view);
      }
      const { at } = program;
      gl.uniform1f(at.u_opacity, (group === undefined ? draw.opacity : 1) * (draw.alpha ?? 1));
      if (buffer.kind !== "line" && buffer.kind !== "ring") {
        const mask = draw.mask instanceof Mask ? draw.mask : undefined;
        const masked = mask?.texture !== undefined && mask.generation === this.generation;
        gl.bindTexture(gl.TEXTURE_2D, masked ? (mask?.texture ?? context.blank) : context.blank);
        gl.uniform1f(at.u_t, draw.t);
        gl.uniform1f(at.u_snap, draw.snap ? 1 : 0);
        gl.uniform1f(at.u_masked, masked ? 1 : 0);
        gl.uniform1f(at.u_glideHides, draw.glideHides === true ? 1 : 0);
        gl.uniform1f(at.u_fade, draw.fade ?? 1);
      }
      gl.bindVertexArray(buffer.vao);
      if (buffer.first !== first) {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer.buffer);
        this.#pointers(buffer.kind, first);
        buffer.first = first;
      }
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    composite();
    gl.bindVertexArray(null);
  }

  #picture(
    context: Context,
    view: ViewUniforms,
    draw: PictureDraw,
    current: Program | undefined,
  ): Program | undefined {
    const { texture } = draw;
    if (!(texture instanceof Texture) || texture.generation !== this.generation) return current;
    const gl = this.#gl;
    const program = context.pictures;
    if (current !== program) {
      gl.useProgram(program.program);
      this.#view(program.at, view);
      gl.bindVertexArray(null);
      gl.bindBuffer(gl.ARRAY_BUFFER, context.quad);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    const { at } = program;
    gl.bindTexture(gl.TEXTURE_2D, texture.texture);
    gl.uniform2f(at.u_at, draw.centre[0], draw.centre[1]);
    gl.uniform2f(at.u_extent, draw.width, draw.height);
    gl.uniform2f(at.u_turn, Math.cos(draw.rotation), Math.sin(draw.rotation));
    gl.uniform1f(at.u_snap, draw.snap ? 1 : 0);
    gl.uniform1f(at.u_opacity, draw.opacity);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return program;
  }

  #view(at: Locations, view: ViewUniforms): void {
    const gl = this.#gl;
    gl.uniform2f(at.u_centre, view.centre[0], view.centre[1]);
    gl.uniform1f(at.u_res, view.resolution);
    gl.uniform2f(at.u_rot, Math.cos(view.rotation), Math.sin(view.rotation));
    gl.uniform2f(at.u_size, view.width, view.height);
    gl.uniform1f(at.u_pr, view.pixelRatio);
  }

  isLost(): boolean {
    return this.#lost || this.#gl.isContextLost();
  }

  dispose(): void {
    this.canvas.removeEventListener("webglcontextlost", this.#lose);
    this.canvas.removeEventListener("webglcontextrestored", this.#restore);
    const gl = this.#gl;
    const context = this.#context;
    if (context !== undefined) {
      this.clearPages();
      this.#releaseSurface(context);
      gl.useProgram(null);
      gl.deleteProgram(context.sprites.program);
      gl.deleteProgram(context.lines.program);
      gl.deleteProgram(context.rings.program);
      gl.deleteProgram(context.composite.program);
      gl.deleteProgram(context.pictures.program);
      gl.deleteBuffer(context.quad);
      gl.deleteTexture(context.blank);
    }
    if (!gl.isContextLost()) gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.#context = undefined;
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
