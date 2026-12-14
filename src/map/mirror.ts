import Layer from "ol/layer/Layer";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { MIRROR_LAYER_Z } from "./layer-order.ts";
import { decodeTile } from "./layers.ts";
import { baseMap, coverResolution, layerExtent, tileGridFor, tileUrl } from "./region.ts";

// The home page's 12 px blur at the view where the region fills a 1920 × 1080 map, baked into the
// art so it grows with the zoom like the art (docs/ui.md section 6.6, Mirrors).
const BLUR = 12;
const REFERENCE_SIZE = [1920, 1080];
// The baked art's longest side in px: the blur removes finer detail anyway.
const BAKED_SIDE = 512;
// The art comes from the coarsest level at least this long on its longest side: a smaller one
// carries too little of it (Vizima's coarsest level, 128 px across, is blank).
const LEAST_SIDE = 256;
// CSS px per mirror canvas px: the blurred mirrors lose nothing drawn coarser, and a full-size fill
// took 12 ms a frame over a 2560 × 1440 map (docs/ui.md section 6.6, Mirrors).
const COARSENESS = 4;

type Extent = readonly [number, number, number, number];

const canvasOf = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
};

const context = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const drawing = canvas.getContext("2d");
  if (drawing === null) throw new Error("No 2D context for the map's mirrors");
  return drawing;
};

// A tile that fails to load leaves its part of the art empty.
async function coarseArt(
  region: LoadedRegion,
  extent: Extent,
): Promise<{ readonly art: HTMLCanvasElement; readonly metresPerPx: number }> {
  const base = baseMap(region.manifest)?.base;
  if (base === undefined) throw new Error("No artwork to mirror");
  const [west, south, east, north] = extent;
  const grid = tileGridFor(base);
  const longest = Math.max(east - west, north - south);
  const found = base.resolutions.findIndex((resolution) => longest / resolution >= LEAST_SIDE);
  const z = found === -1 ? base.resolutions.length - 1 : found;
  const resolution = grid.getResolution(z);
  const scale = Math.min(1, BAKED_SIDE / (longest / resolution));
  const metresPerPx = resolution / scale;
  const art = canvasOf((east - west) / metresPerPx, (north - south) / metresPerPx);
  const drawing = context(art);
  const tiles: Array<Promise<void>> = [];
  grid.forEachTileCoord([...extent], z, (tileCoord) => {
    const [, x = 0, y = 0] = tileCoord;
    const url = tileUrl(base, region.baseUrl, z, x, y);
    if (url === undefined) return;
    const [tileWest = 0, tileSouth = 0, tileEast = 0, tileNorth = 0] =
      grid.getTileCoordExtent(tileCoord);
    const draw = (image: HTMLImageElement) =>
      drawing.drawImage(
        image,
        (tileWest - west) / metresPerPx,
        (north - tileNorth) / metresPerPx,
        (tileEast - tileWest) / metresPerPx,
        (tileNorth - tileSouth) / metresPerPx,
      );
    tiles.push(decodeTile(url).then(draw, () => {}));
  });
  await Promise.all(tiles);
  return { art, metresPerPx };
}

// The art and its mirror images in a 2 × 2 block, blurred with its neighbours round it, so the block
// repeats into an endless mirrored plane without a seam.
function mirroredBlock(art: HTMLCanvasElement, blur: number): HTMLCanvasElement {
  const { width, height } = art;
  const pad = Math.min(Math.ceil(3 * blur), width, height);
  const plane = canvasOf(2 * width + 2 * pad, 2 * height + 2 * pad);
  const drawing = context(plane);
  for (let column = -1; column <= 2; column++) {
    for (let row = -1; row <= 2; row++) {
      const flipX = column % 2 !== 0;
      const flipY = row % 2 !== 0;
      drawing.setTransform(
        flipX ? -1 : 1,
        0,
        0,
        flipY ? -1 : 1,
        pad + (column + (flipX ? 1 : 0)) * width,
        pad + (row + (flipY ? 1 : 0)) * height,
      );
      drawing.drawImage(art, 0, 0);
    }
  }
  const block = canvasOf(2 * width, 2 * height);
  const blurred = context(block);
  if ("filter" in CanvasRenderingContext2D.prototype) {
    blurred.filter = `blur(${blur}px)`;
    blurred.drawImage(plane, -pad, -pad);
  } else {
    // A canvas without `filter`: shrinking and enlarging again smooths about as much.
    const step = Math.max(1, blur);
    const small = canvasOf(plane.width / step, plane.height / step);
    context(small).drawImage(plane, 0, 0, small.width, small.height);
    blurred.drawImage(small, -pad, -pad, plane.width, plane.height);
    small.width = 0;
  }
  plane.width = 0;
  return block;
}

class MirrorLayer extends Layer {
  readonly #extent: Extent;
  readonly #element = document.createElement("div");
  readonly #canvas = document.createElement("canvas");
  #pattern: CanvasPattern | undefined;
  #art: { readonly width: number; readonly height: number } = { width: 1, height: 1 };

  constructor(extent: Extent) {
    super({ zIndex: MIRROR_LAYER_Z });
    this.#extent = extent;
    this.#element.className = "atlas-map-mirror";
    this.#element.setAttribute("aria-hidden", "true");
    this.#element.append(this.#canvas);
  }

  show(block: HTMLCanvasElement, art: { readonly width: number; readonly height: number }): void {
    // The pattern keeps its own copy of the block.
    this.#pattern = context(this.#canvas).createPattern(block, "repeat") ?? undefined;
    this.#art = art;
    this.changed();
  }

  release(): void {
    this.#canvas.width = 0;
    this.#pattern = undefined;
  }

  override render(frameState: FrameState | null): HTMLElement | null {
    const pattern = this.#pattern;
    if (pattern === undefined || frameState === null) return null;
    const [west, south, east, north] = this.#extent;
    const [width = 0, height = 0] = frameState.size;
    // The view never turns (docs/ui.md section 9.5), so the transform is a scale and a shift.
    const [a = 1, , , d = 1, tx = 0, ty = 0] = frameState.coordinateToPixelTransform;
    const left = (a * west + tx) / COARSENESS;
    const right = (a * east + tx) / COARSENESS;
    const top = (d * north + ty) / COARSENESS;
    const bottom = (d * south + ty) / COARSENESS;
    const canvasWidth = Math.ceil(width / COARSENESS);
    const canvasHeight = Math.ceil(height / COARSENESS);
    if (left <= 0 && top <= 0 && right * COARSENESS >= width && bottom * COARSENESS >= height)
      return null;
    const canvas = this.#canvas;
    if (canvas.width !== canvasWidth || canvas.height !== canvasHeight) {
      canvas.width = canvasWidth;
      canvas.height = canvasHeight;
      canvas.style.width = `${canvasWidth * COARSENESS}px`;
      canvas.style.height = `${canvasHeight * COARSENESS}px`;
    }
    const drawing = context(canvas);
    drawing.clearRect(0, 0, canvasWidth, canvasHeight);
    pattern.setTransform(
      new DOMMatrix([
        (right - left) / this.#art.width,
        0,
        0,
        (bottom - top) / this.#art.height,
        left,
        top,
      ]),
    );
    drawing.fillStyle = pattern;
    drawing.beginPath();
    drawing.rect(0, 0, canvasWidth, canvasHeight);
    // The hole stops on whole canvas pixels inside the extent, so the art's edge lies over its
    // mirror, never over the map's background.
    const holeLeft = Math.ceil(left);
    const holeTop = Math.ceil(top);
    const holeRight = Math.floor(right);
    const holeBottom = Math.floor(bottom);
    if (holeRight > holeLeft && holeBottom > holeTop)
      drawing.rect(holeLeft, holeTop, holeRight - holeLeft, holeBottom - holeTop);
    drawing.fill("evenodd");
    return this.#element;
  }
}

// Unmanaged, so the mirrors stay out of the map's layer list, its hits and the accessibility tree
// (docs/ui.md section 6.6, Mirrors). Returns the function that removes them.
export function addMirrors(map: OlMap, region: LoadedRegion): () => void {
  if (baseMap(region.manifest) === undefined) return () => {};
  const extent = layerExtent(region.manifest);
  const layer = new MirrorLayer(extent);
  layer.setMap(map);
  let removed = false;
  // After the first complete frame, like the next zoom levels (docs/ui.md section 6.6): no blurred
  // image shows before the map, and the coarsest tiles are in the cache by then.
  map.once("rendercomplete", () => {
    if (removed) return;
    const blurMetres = BLUR * coverResolution(extent, REFERENCE_SIZE);
    coarseArt(region, extent).then(
      ({ art, metresPerPx }) => {
        if (removed) return;
        const block = mirroredBlock(art, blurMetres / metresPerPx);
        layer.show(block, { width: art.width, height: art.height });
        art.width = 0;
        block.width = 0;
      },
      () => {},
    );
  });
  return () => {
    removed = true;
    layer.setMap(null);
    layer.release();
    layer.dispose();
  };
}
