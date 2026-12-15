import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { GlProbe, GpuBuffer, GpuMask } from "../../src/map/gl/backend.ts";
import type { CDPSession, Page } from "playwright";

// A pin that shows up away from the map's edges, where the frame before drew nothing near the spot
// it moved from, has popped in. Off by default: the drawImage hook costs frame time.
// PERF_POPIN_DUMP=<folder> also writes each gesture's frames there, for a closer look, and with
// PERF_POPIN_SHOTS=1 every frame the compositor shows, as JPEG named by its page time in ms.
export const popInEnabled = process.env["PERF_POPIN"] === "1";

interface Sprite {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  // Drawn partly transparent: a fade, reported by the GL layers or the canvas's globalAlpha.
  readonly fading?: true;
}
interface Tile extends Sprite {
  readonly id: number;
}
export interface Frame {
  readonly time: number;
  readonly sprites: Array<Sprite>;
  readonly tiles: Array<Tile>;
  readonly width: number;
  readonly height: number;
}
export interface PopIns {
  readonly frames: number;
  readonly compared: number;
  readonly popIns: number;
  readonly samples: ReadonlyArray<{
    frame: number;
    time: number;
    x: number;
    y: number;
    w: number;
    h: number;
    kind: PopInKind;
  }>;
  // Pop-ins by the sprite's drawn size in whole px, which tells the kinds of pin apart.
  readonly bySize: Readonly<Record<string, number>>;
  readonly byKind: Readonly<Record<PopInKind, number>>;
}

const KEY = "__atlasPopIn";

export function installPopIn(): void {
  const ids = new WeakMap<object, number>();
  let next = 1;
  const idOf = (source: object) => {
    let id = ids.get(source);
    if (id === undefined) {
      id = next++;
      ids.set(source, id);
    }
    return id;
  };
  // Playwright serialises this function alone, so the GL reader lives inside it.
  interface SpriteAt {
    readonly x: number;
    readonly y: number;
    readonly fromX: number;
    readonly fromY: number;
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
    readonly owner: number;
  }

  function readSprites(bytes: Uint8Array, glide: boolean, stride: number): Array<SpriteAt> {
    const copy = bytes.slice();
    const f32 = new Float32Array(copy.buffer);
    const u16 = new Uint16Array(copy.buffer);
    const u32 = new Uint32Array(copy.buffer);
    const sprites: Array<SpriteAt> = [];
    for (let at = 0; at < copy.byteLength; at += stride) {
      const f = at / 4;
      const h = at / 2;
      const x = f32[f] ?? 0;
      const y = f32[f + 1] ?? 0;
      sprites.push({
        x,
        y,
        fromX: glide ? (f32[f + 8] ?? 0) : x,
        fromY: glide ? (f32[f + 9] ?? 0) : y,
        left: f32[f + 2] ?? 0,
        top: f32[f + 3] ?? 0,
        width: u16[h + 8] ?? 0,
        height: u16[h + 9] ?? 0,
        owner: u32[f + 6] ?? 0,
      });
    }
    return sprites;
  }

  const sprites = new WeakMap<GpuBuffer, Array<SpriteAt>>();
  const flagsOf = new WeakMap<GpuMask, Uint8Array>();
  const gl: GlProbe = {
    upload(buffer, bytes) {
      if (buffer.count > 0)
        sprites.set(
          buffer,
          readSprites(bytes, buffer.kind === "glide", buffer.bytes / buffer.count),
        );
    },
    mask(mask, flags) {
      flagsOf.set(mask, flags.slice());
    },
    frame(view, draws, renderBuffer, MASK_FADE, MASK_GLIDE, MASK_HIDDEN) {
      const frames = state.frames;
      if (frames === undefined) return;
      const now = document.timeline.currentTime;
      const time = typeof now === "number" ? now : performance.now();
      let frame = frames.at(-1);
      if (frame === undefined || frame.time !== time) {
        frame = { time, sprites: [], tiles: [], width: view.width, height: view.height };
        frames.push(frame);
      }
      const cos = Math.cos(view.rotation);
      const sin = Math.sin(view.rotation);
      const [cx, cy] = view.centre;
      const scale = view.pixelRatio / view.resolution;

      for (const draw of draws) {
        const list = sprites.get(draw.buffer);
        if (list === undefined) continue;
        const flags = draw.mask === undefined ? undefined : flagsOf.get(draw.mask);
        const first = draw.first ?? 0;
        for (const sprite of list.slice(first, first + (draw.count ?? list.length))) {
          const flag = flags?.[sprite.owner] ?? 0;
          if (flag === MASK_HIDDEN || (flag === MASK_GLIDE && draw.glideHides === true)) continue;
          // A fade's level: the draw's, with a running fade's head start; a name's fade sets the
          // draw's opacity, which a dimmed layer's combined image sets too.
          const own =
            draw.mask === undefined || (flag >= MASK_FADE && flag < MASK_GLIDE)
              ? (draw.fade ?? 1) + (flag > 0 ? (flag - MASK_FADE) / (MASK_GLIDE - MASK_FADE) : 0)
              : 1;
          const shown =
            Math.min(1, own) *
            (draw.alpha ?? 1) *
            (draw.composite === undefined ? draw.opacity : 1);
          // A sprite drawn fully transparent, a fade's first frame, shows nothing.
          if (shown <= 0) continue;
          const fading = shown < 1;
          const x = sprite.fromX + (sprite.x - sprite.fromX) * draw.t;
          const y = sprite.fromY + (sprite.y - sprite.fromY) * draw.t;
          const dx = x - cx;
          const dy = y - cy;
          const px = view.width / 2 + (cos * dx + sin * dy) * scale + sprite.left;
          const py = view.height / 2 - (-sin * dx + cos * dy) * scale + sprite.top;
          const w = sprite.width;
          const h = sprite.height;
          // Only what the canvas path would draw: the view and its render buffer.
          const reach = renderBuffer * view.pixelRatio;
          if (
            px + w < -reach ||
            py + h < -reach ||
            px > view.width + reach ||
            py > view.height + reach
          )
            continue;
          if (w > 4 && h > 4 && w <= 96 && h <= 96 && w <= 2.2 * h)
            frame.sprites.push({
              x: px + w / 2,
              y: py + h / 2,
              w,
              h,
              ...(fading ? { fading } : {}),
            });
        }
      }
    },
  };
  const state: { frames: Array<Frame> | undefined; gl: GlProbe } = { frames: undefined, gl };
  Object.defineProperty(window, "__atlasPopIn", { value: state });
  const draw: unknown = Reflect.get(CanvasRenderingContext2D.prototype, "drawImage");
  if (typeof draw !== "function") return;
  const sizeOf = (source: CanvasImageSource): [number, number] =>
    source instanceof HTMLImageElement
      ? [source.naturalWidth, source.naturalHeight]
      : source instanceof SVGImageElement || source instanceof VideoFrame
        ? [0, 0]
        : [Number(Reflect.get(source, "width")), Number(Reflect.get(source, "height"))];
  CanvasRenderingContext2D.prototype.drawImage = function (
    this: CanvasRenderingContext2D,
    source: CanvasImageSource,
    ...args: Array<number>
  ) {
    const frames = state.frames;
    const canvas = this.canvas;
    // The main map's layer canvases only: the overview map's are far smaller.
    if (frames !== undefined && canvas.isConnected && canvas.width >= 600) {
      const [sw, sh] = sizeOf(source);
      const [dx = 0, dy = 0, dw = sw, dh = sh] =
        args.length >= 8 ? args.slice(4) : args.length >= 4 ? args : [args[0], args[1], sw, sh];
      const m = this.getTransform();
      const x = m.a * (dx + dw / 2) + m.c * (dy + dh / 2) + m.e;
      const y = m.b * (dx + dw / 2) + m.d * (dy + dh / 2) + m.f;
      const w = Math.abs(m.a * dw);
      const h = Math.abs(m.d * dh);
      const time = document.timeline.currentTime;
      const at = typeof time === "number" ? time : performance.now();
      let frame = frames.at(-1);
      if (frame === undefined || frame.time !== at) {
        frame = { time: at, sprites: [], tiles: [], width: canvas.width, height: canvas.height };
        frames.push(frame);
      }
      // OpenLayers draws a tile in clip rects where levels overlap, some of them empty: an empty
      // one draws nothing, and the others place the whole image.
      const [sx = 0, sy = 0, cw = sw, ch = sh] = args.length >= 8 ? args : [];
      if (cw === 0 || ch === 0 || dw === 0 || dh === 0) {
        // Nothing drawn.
      } else if (sw >= 200 && sh >= 200) {
        const scaleX = dw / cw;
        const scaleY = dh / ch;
        const left = dx - sx * scaleX;
        const top = dy - sy * scaleY;
        frame.tiles.push({
          id: idOf(source),
          x: m.a * (left + (sw * scaleX) / 2) + m.c * (top + (sh * scaleY) / 2) + m.e,
          y: m.b * (left + (sw * scaleX) / 2) + m.d * (top + (sh * scaleY) / 2) + m.f,
          w: Math.abs(m.a * sw * scaleX),
          h: Math.abs(m.d * sh * scaleY),
        });
      }
      // Pins and their badges; a place name's label is far wider than tall. A sprite drawn fully
      // transparent shows nothing; one drawn partly is fading.
      else if (w > 4 && h > 4 && w <= 96 && h <= 96 && w <= 2.2 * h && this.globalAlpha > 0)
        frame.sprites.push({ x, y, w, h, ...(this.globalAlpha < 1 ? { fading: true } : {}) });
    }
    Reflect.apply(draw, this, [source, ...args]);
  } as CanvasRenderingContext2D["drawImage"];
}

const dumpTo = process.env["PERF_POPIN_DUMP"] ?? "";
let stopShots: (() => Promise<void>) | undefined;

export async function startPopIn(page: Page, cdp?: CDPSession): Promise<void> {
  await page.evaluate((key) => {
    Reflect.set(Reflect.get(window, key) as object, "frames", []);
  }, KEY);
  if (dumpTo !== "" && process.env["PERF_POPIN_SHOTS"] === "1" && cdp !== undefined)
    stopShots = await startShots(page, cdp, join(dumpTo, `shots-${Date.now()}`));
}

// The screencast's timestamps are wall-clock seconds; the counter's frames are page ms.
async function startShots(page: Page, cdp: CDPSession, folder: string) {
  mkdirSync(folder, { recursive: true });
  const origin = await page.evaluate(() => performance.timeOrigin);
  const writes: Array<Promise<unknown>> = [];
  const take = (event: {
    data: string;
    sessionId: number;
    metadata: { timestamp?: number };
  }): void => {
    const at = (event.metadata.timestamp ?? 0) * 1000 - origin;
    writeFileSync(join(folder, `${at.toFixed(1).padStart(9, "0")}.jpg`), event.data, "base64");
    writes.push(cdp.send("Page.screencastFrameAck", { sessionId: event.sessionId }));
  };
  cdp.on("Page.screencastFrame", take);
  await cdp.send("Page.startScreencast", { format: "jpeg", quality: 95, everyNthFrame: 1 });
  return async () => {
    await cdp.send("Page.stopScreencast");
    cdp.off("Page.screencastFrame", take);
    await Promise.allSettled(writes);
  };
}

// How far, in canvas px, from the edges a spot counts as inside, and how near a drawn sprite must
// have been to where a new one moved from.
const INSET = 48;
const NEAR = 16;

export async function stopPopIn(page: Page): Promise<PopIns> {
  const frames = await page.evaluate((key) => {
    const state = Reflect.get(window, key) as { frames: Array<Frame> | undefined };
    const taken = state.frames ?? [];
    state.frames = undefined;
    return taken;
  }, KEY);
  await stopShots?.();
  stopShots = undefined;
  const cover = await coverOf(page);
  if (dumpTo !== "") {
    mkdirSync(dumpTo, { recursive: true });
    const at = Date.now();
    writeFileSync(join(dumpTo, `frames-${at}.json`), JSON.stringify(frames));
    writeFileSync(join(dumpTo, `cover-${at}.json`), JSON.stringify(cover));
  }
  return countPopIns(frames, 40, coveredBy(cover));
}

// Which spots of the map, in device px, something else is drawn over, on a grid of COVER px; the
// panels hold still during a gesture.
const COVER = 8;
export interface Cover {
  readonly ratio: number;
  readonly columns: number;
  readonly open: ReadonlyArray<boolean>;
}

function coverOf(page: Page): Promise<Cover> {
  return page.evaluate((cell) => {
    const columns = Math.ceil(innerWidth / cell);
    const open: Array<boolean> = [];
    for (let y = 0; y < innerHeight; y += cell)
      for (let x = 0; x < innerWidth; x += cell) {
        const hit = document.elementFromPoint(x + cell / 2, y + cell / 2);
        open.push(hit instanceof HTMLCanvasElement || hit?.closest(".ol-layers") != null);
      }
    return { ratio: devicePixelRatio, columns, open };
  }, COVER);
}

export const coveredBy =
  ({ ratio, columns, open }: Cover) =>
  (x: number, y: number): boolean =>
    open[Math.floor(y / ratio / COVER) * columns + Math.floor(x / ratio / COVER)] === false;

// How each counted sprite came to be there, judged from the frames before it in the same terms on
// both renderers, first match wins: `covered`, a panel or control lies over the spot, so nothing
// shows; `glide`, a gliding sprite was near the spot in one of the last few frames (a landing, or a
// group's badge where its members arrived); `blink`, the same-sized sprite was at the spot within
// BLINK_MS and missed the frame before; `edge`, the spot was near the view's edge;
// `untracked`, the frame before shares no tile with its own predecessor, so its glides are unseen;
// `bare`, none of those, a pin that appeared with no motion near it. `fade` comes before all but
// `covered`: the sprite was drawn partly transparent, fading in or out, on either path. A sprite
// drawn fully transparent is left out.
export type PopInKind = "glide" | "fade" | "edge" | "blink" | "covered" | "untracked" | "bare";

// Device px: a sprite at rest maps onto itself within REST between frames, a gliding one moves at
// most MOVED in a frame; a glide's last drawn frame can stop short of its landing by GLIDE_NEAR
// when frames drop; the glide look-back in frames.
const REST = 2;
const MOVED = 192;
const GLIDE_NEAR = 96;
const GLIDE_BACK = 4;
// Page ms a sprite missing from the frame before was last seen within to count as a blink: a count of
// frames spans seconds of a rest between gestures, or a few ms of fade frames.
const BLINK_MS = 250;
const EDGE = 96;

interface Fit {
  readonly scale: number;
  readonly tx: number;
  readonly ty: number;
}

// The view's change between the frames, from the tiles both drew: a scale and a shift. OpenLayers
// rounds each tile's edges to a pixel, so one tile's width gives the scale to a pixel in its size
// and the shift drifts by that times the distance from the origin; the spread of several tiles'
// centres gives it to a pixel in the spread. The shift is the median of the tiles' own.
function fitOf(before: Frame, now: Frame): Fit | undefined {
  const tiles = new Map(before.tiles.map((tile) => [tile.id, tile]));
  const pairs = now.tiles.flatMap((tile) => {
    const old = tiles.get(tile.id);
    return old === undefined || old.w === 0 || tile.w === 0 ? [] : [{ old, tile }];
  });
  if (pairs.length === 0) return undefined;
  const median = (values: Array<number>) =>
    values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
  const mean = (values: Array<number>) =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  const ox = mean(pairs.map(({ old }) => old.x));
  const oy = mean(pairs.map(({ old }) => old.y));
  const nx = mean(pairs.map(({ tile }) => tile.x));
  const ny = mean(pairs.map(({ tile }) => tile.y));
  let along = 0;
  let spread = 0;
  for (const { old, tile } of pairs) {
    along += (old.x - ox) * (tile.x - nx) + (old.y - oy) * (tile.y - ny);
    spread += (old.x - ox) ** 2 + (old.y - oy) ** 2;
  }
  const widths = median(pairs.map(({ old, tile }) => tile.w / old.w));
  // Tiles less than one apart tell the scale less well than their widths.
  const scale = spread >= median(pairs.map(({ old }) => old.w)) ** 2 ? along / spread : widths;
  return {
    scale,
    tx: median(pairs.map(({ old, tile }) => tile.x - scale * old.x)),
    ty: median(pairs.map(({ old, tile }) => tile.y - scale * old.y)),
  };
}

const back = (fit: Fit, x: number, y: number): [number, number] => [
  (x - fit.tx) / fit.scale,
  (y - fit.ty) / fit.scale,
];
const sameSize = (one: Sprite, other: Sprite) =>
  Math.abs(one.w - other.w) <= 1 && Math.abs(one.h - other.h) <= 1;
const inside = (x: number, y: number, frame: Frame, inset: number) =>
  x > inset && y > inset && x < frame.width - inset && y < frame.height - inset;

export function countPopIns(
  frames: ReadonlyArray<Frame>,
  keep = 40,
  covered: (x: number, y: number) => boolean = () => false,
): PopIns {
  // fits[i] maps frame i - 1 onto frame i.
  const fits = frames.map((now, index) => {
    const before = frames[index - 1];
    return before === undefined ? undefined : fitOf(before, now);
  });
  // The sprites of each frame that moved against the map since the frame before, from a sprite
  // within MOVED: glides. A sprite with nothing near it before appeared and does not count.
  const moving = frames.map((now, index) => {
    const before = frames[index - 1];
    const fit = fits[index];
    if (before === undefined || fit === undefined) return [];
    return now.sprites.filter((sprite) => {
      const [px, py] = back(fit, sprite.x, sprite.y);
      const rest = before.sprites.some(
        (old) => sameSize(old, sprite) && Math.hypot(old.x - px, old.y - py) <= REST,
      );
      return !rest && before.sprites.some((old) => Math.hypot(old.x - px, old.y - py) <= MOVED);
    });
  });
  // Where a spot of frame `index` was in frame `to`, through the fits between them.
  const trace = (index: number, to: number, x: number, y: number) => {
    let at: [number, number] | undefined = [x, y];
    for (let step = index; step > to && at !== undefined; step--) {
      const fit = fits[step];
      at = fit === undefined ? undefined : back(fit, at[0], at[1]);
    }
    return at;
  };
  let compared = 0;
  const samples: Array<PopIns["samples"][number]> = [];
  for (let index = 1; index < frames.length; index++) {
    const before = frames[index - 1];
    const now = frames[index];
    const fit = fits[index];
    if (before === undefined || now === undefined || fit === undefined) continue;
    compared++;
    for (const sprite of now.sprites) {
      if (!inside(sprite.x, sprite.y, now, INSET)) continue;
      const [px, py] = back(fit, sprite.x, sprite.y);
      if (!inside(px, py, before, INSET)) continue;
      if (before.sprites.some((old) => Math.hypot(old.x - px, old.y - py) <= NEAR)) continue;
      const kind = ((): PopInKind => {
        if (covered(sprite.x, sprite.y)) return "covered";
        if (sprite.fading === true) return "fade";
        for (let earlier = index - 1; earlier >= Math.max(1, index - GLIDE_BACK); earlier--) {
          const at = trace(index, earlier, sprite.x, sprite.y);
          if (at === undefined) break;
          if (
            moving[earlier]?.some((old) => Math.hypot(old.x - at[0], old.y - at[1]) <= GLIDE_NEAR)
          )
            return "glide";
        }
        for (let earlier = index - 2; earlier >= 0; earlier--) {
          const frame = frames[earlier];
          if (frame === undefined || now.time - frame.time > BLINK_MS) break;
          const at = trace(index, earlier, sprite.x, sprite.y);
          if (at === undefined) break;
          if (
            frame.sprites.some(
              (old) => sameSize(old, sprite) && Math.hypot(old.x - at[0], old.y - at[1]) <= NEAR,
            )
          )
            return "blink";
        }
        if (!inside(px, py, before, EDGE) || !inside(sprite.x, sprite.y, now, EDGE)) return "edge";
        return fits[index - 1] === undefined ? "untracked" : "bare";
      })();
      samples.push({
        frame: index,
        time: now.time,
        x: sprite.x,
        y: sprite.y,
        w: sprite.w,
        h: sprite.h,
        kind,
      });
    }
  }
  const bySize: Record<string, number> = {};
  const byKind: Record<PopInKind, number> = {
    glide: 0,
    fade: 0,
    edge: 0,
    blink: 0,
    covered: 0,
    untracked: 0,
    bare: 0,
  };
  for (const { w, h, kind } of samples) {
    const size = `${Math.round(w)}x${Math.round(h)}`;
    bySize[size] = (bySize[size] ?? 0) + 1;
    byKind[kind] += 1;
  }
  return {
    frames: frames.length,
    compared,
    popIns: samples.length,
    samples: [
      ...samples.filter((sample) => sample.kind !== "glide"),
      ...samples.filter((sample) => sample.kind === "glide"),
    ].slice(0, keep),
    bySize,
    byKind,
  };
}
