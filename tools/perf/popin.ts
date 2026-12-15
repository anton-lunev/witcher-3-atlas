import type { Page } from "playwright";

// A pin that shows up away from the map's edges, where the frame before drew nothing near the spot
// it moved from, has popped in. Off by default: the drawImage hook costs frame time.
export const popInEnabled = process.env["PERF_POPIN"] === "1";

interface Sprite {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
interface Tile extends Sprite {
  readonly id: number;
}
interface Frame {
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
  readonly samples: ReadonlyArray<{ frame: number; x: number; y: number; w: number; h: number }>;
  // Pop-ins by the sprite's drawn size in whole px, which tells the kinds of pin apart.
  readonly bySize: Readonly<Record<string, number>>;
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
  const state: { frames: Array<Frame> | undefined } = { frames: undefined };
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
      if (sw >= 200 && sh >= 200) frame.tiles.push({ id: idOf(source), x, y, w, h });
      // Pins and their badges; a place name's label is far wider than tall.
      else if (w > 4 && h > 4 && w <= 96 && h <= 96 && w <= 2.2 * h)
        frame.sprites.push({ x, y, w, h });
    }
    Reflect.apply(draw, this, [source, ...args]);
  } as CanvasRenderingContext2D["drawImage"];
}

export async function startPopIn(page: Page): Promise<void> {
  await page.evaluate((key) => {
    Reflect.set(Reflect.get(window, key) as object, "frames", []);
  }, KEY);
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
  return countPopIns(frames);
}

export function countPopIns(frames: ReadonlyArray<Frame>): PopIns {
  let compared = 0;
  const samples: Array<PopIns["samples"][number]> = [];
  for (let index = 1; index < frames.length; index++) {
    const before = frames[index - 1];
    const now = frames[index];
    if (before === undefined || now === undefined) continue;
    // The view's change between the frames, from the tiles both drew: a scale and a shift.
    const tiles = new Map(before.tiles.map((tile) => [tile.id, tile]));
    const fits = now.tiles.flatMap((tile) => {
      const old = tiles.get(tile.id);
      if (old === undefined || old.w === 0 || tile.w === 0) return [];
      const scale = tile.w / old.w;
      return [{ scale, tx: tile.x - scale * old.x, ty: tile.y - scale * old.y }];
    });
    if (fits.length === 0) continue;
    const median = (values: Array<number>) =>
      values.sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
    const scale = median(fits.map((fit) => fit.scale));
    const tx = median(fits.map((fit) => fit.tx));
    const ty = median(fits.map((fit) => fit.ty));
    compared++;
    const inside = (x: number, y: number, frame: Frame) =>
      x > INSET && y > INSET && x < frame.width - INSET && y < frame.height - INSET;
    for (const sprite of now.sprites) {
      if (!inside(sprite.x, sprite.y, now)) continue;
      const px = (sprite.x - tx) / scale;
      const py = (sprite.y - ty) / scale;
      if (!inside(px, py, before)) continue;
      const near = before.sprites.some((old) => Math.hypot(old.x - px, old.y - py) <= NEAR);
      if (!near) samples.push({ frame: index, x: sprite.x, y: sprite.y, w: sprite.w, h: sprite.h });
    }
  }
  const bySize: Record<string, number> = {};
  for (const { w, h } of samples) {
    const size = `${Math.round(w)}x${Math.round(h)}`;
    bySize[size] = (bySize[size] ?? 0) + 1;
  }
  return {
    frames: frames.length,
    compared,
    popIns: samples.length,
    samples: samples.slice(0, 20),
    bySize,
  };
}
