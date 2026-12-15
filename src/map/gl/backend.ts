// What the pin scene asks of a graphics API. Grouping, glides and the atlas packer never see the
// API, so a WebGPU backend would implement this interface and nothing else (docs/performance.md).

export type TexelSource = HTMLCanvasElement | ImageBitmap | OffscreenCanvas;

// Bytes per sprite at rest: to x, y (f32); left, top (f32, device px from the anchor); width,
// height and the atlas texel x, y (u16); owner (u32, the cluster's index in its list); alpha, page (u8).
export const STATIC_STRIDE = 32;
// A gliding sprite adds where it glides from: x, y (f32).
export const GLIDE_STRIDE = 40;
// Floats per line: a x, y; b x, y (map units); half width (device px); premultiplied r, g, b, a.
export const LINE_FLOATS = 9;
// Floats per ring: centre x, y and radius (map units); half the line's width (device px, 0 fills
// the disc); dash and gap (device px, 0 for a solid line); premultiplied r, g, b, a.
export const RING_FLOATS = 10;
// Atlas pages are square; up to four are bound at once. A backend may take smaller pages.
export const PAGE_SIZE = 2048;
export const MAX_PAGES = 4;
// The mask texture's row length, in owners.
export const MASK_WIDTH = 4096;
// An owner's mask byte: drawn, fading in, hidden while a glide runs, or hidden (the hovered cluster).
// Bytes 1 through 127 carry the head start of a fade already running at the next level change.
export const MASK_FADE = 1;
export const MASK_GLIDE = 128;
export const MASK_HIDDEN = 255;

export type BufferKind = "static" | "glide" | "line" | "ring";

export interface GpuBuffer {
  readonly kind: BufferKind;
  readonly count: number;
  readonly bytes: number;
}

export interface GpuMask {
  readonly owners: number;
}

export interface Draw {
  readonly buffer: GpuBuffer;
  // A run of the buffer's instances; all of them when left out.
  readonly first?: number;
  readonly count?: number;
  // A glide's eased progress, 0 to 1; 1 for sprites at rest.
  readonly t: number;
  readonly opacity: number;
  // Multiplies the draw's own pixels, inside a dimmed layer's combined image too: a fade.
  readonly alpha?: number;
  // OpenLayers dims the combined layer, then draws its glides separately.
  readonly composite?: object | undefined;
  readonly snap: boolean;
  readonly mask?: GpuMask | undefined;
  // Whether owners marked MASK_GLIDE are hidden in this frame.
  readonly glideHides?: boolean;
  // Base opacity for fading owners, or the whole sprite draw without a mask.
  readonly fade?: number;
}

// Non-square mip levels can keep one side at a single texel for several halvings.
export function mipBytes(width: number, height: number): number {
  let bytes = 0;
  for (;;) {
    bytes += width * height * 4;
    if (width === 1 && height === 1) return bytes;
    width = Math.max(1, Math.floor(width / 2));
    height = Math.max(1, Math.floor(height / 2));
  }
}

export interface GpuTexture {
  readonly width: number;
  readonly height: number;
  readonly bytes: number;
}

// A picture drawn whole round its centre, as OpenLayers draws a rotated icon.
export interface PictureDraw {
  readonly texture: GpuTexture;
  readonly centre: readonly [number, number];
  // Device px at this view.
  readonly width: number;
  readonly height: number;
  // Clockwise on the screen, as an icon's rotation.
  readonly rotation: number;
  readonly opacity: number;
  readonly snap: boolean;
}

export interface ViewUniforms {
  readonly centre: readonly [number, number];
  readonly resolution: number;
  readonly rotation: number;
  // Device px.
  readonly width: number;
  readonly height: number;
  readonly pixelRatio: number;
}

export const GL_DIAGNOSTICS = import.meta.env.DEV || import.meta.env.VITE_ATLAS_PERF === "1";

// Only the harness installs a reader. It sees the same masks and buffers as the shader.
export interface GlProbe {
  upload(buffer: GpuBuffer, bytes: Uint8Array): void;
  mask(mask: GpuMask, flags: Uint8Array): void;
  frame(
    view: ViewUniforms,
    draws: ReadonlyArray<Draw>,
    renderBuffer: number,
    fade: number,
    glide: number,
    hidden: number,
  ): void;
}

declare global {
  interface Window {
    __atlasPopIn?: { gl?: GlProbe };
  }
}

export interface SpriteBackend {
  readonly canvas: HTMLCanvasElement;
  // The side of an atlas page, in texels.
  readonly pageSize: number;
  // Bumped when a lost context comes back: every buffer, mask and page made before is gone.
  readonly generation: number;
  clearPages(): void;
  writeAtlas(page: number, x: number, y: number, source: TexelSource): void;
  createBuffer(kind: BufferKind, data: Uint8Array, count: number): GpuBuffer;
  deleteBuffer(buffer: GpuBuffer): void;
  createMask(): GpuMask;
  // `flags` holds one byte per owner, padded to whole rows of MASK_WIDTH.
  writeMask(mask: GpuMask, flags: Uint8Array): void;
  deleteMask(mask: GpuMask): void;
  // Mipmapped, for pictures drawn smaller than their texels.
  createTexture(width: number, height: number): GpuTexture | undefined;
  uploadRows(texture: GpuTexture, source: TexelSource, first: number, rows: number): void;
  deleteTexture(texture: GpuTexture): void;
  draw(view: ViewUniforms, draws: ReadonlyArray<Draw | PictureDraw>): void;
  isLost(): boolean;
  dispose(): void;
}
