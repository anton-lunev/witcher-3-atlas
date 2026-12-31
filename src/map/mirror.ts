import Layer, { inView } from "ol/layer/Layer";
import TileLayer from "ol/layer/Tile";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import { unByKey } from "ol/Observable";
import type RenderEvent from "ol/render/Event";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { MIRROR_LAYER_Z } from "./layer-order.ts";
import { tileBitmap } from "./layers.ts";
import { baseMap, layerExtent, tileGridFor, tileUrl } from "./region.ts";
import { holdTileBytes } from "./tile-bytes.ts";

// The blur as a share of the art's longer side, baked in so it grows with the zoom like the art.
// Weaker blurs left mirrored coasts recognisable (docs/ui.md section 6.6, Calmer mirrors).
const BLUR_SHARE = 1 / 8;
// The baked art's longest side in px: the blur removes finer detail anyway.
const BAKED_SIDE = 512;
// The art comes from the coarsest level at least this long on its longest side: a smaller one
// carries too little of it.
const LEAST_SIDE = 256;
// CSS px per mirror canvas px: the blurred mirrors lose nothing drawn coarser, and a full-size fill
// took 12 ms a frame over a 2560 × 1440 map (docs/ui.md section 6.6, Mirrors).
const COARSENESS = 4;
// The painting's 5% fade, capped on zoomed-in maps (docs/ui.md section 6.6, Mirrors).
const MAX_FADE = 64 / COARSENESS;
const fadeWidth = (gap: number, span: number) => Math.max(0, Math.min(gap, span * 0.05, MAX_FADE));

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

interface ArtTile {
  readonly url: string;
  readonly extent: Extent;
}

function coarseTiles(region: LoadedRegion, extent: Extent) {
  const base = baseMap(region.manifest)?.base;
  if (base === undefined) return undefined;
  const [west, south, east, north] = extent;
  const grid = tileGridFor(base);
  const longest = Math.max(east - west, north - south);
  const found = base.resolutions.findIndex((resolution) => longest / resolution >= LEAST_SIDE);
  const z = found === -1 ? base.resolutions.length - 1 : found;
  const resolution = grid.getResolution(z);
  const scale = Math.min(1, BAKED_SIDE / (longest / resolution));
  const tiles: Array<ArtTile> = [];
  grid.forEachTileCoord([...extent], z, (tileCoord) => {
    const [, x = 0, y = 0] = tileCoord;
    const url = tileUrl(base, region.baseUrl, z, x, y);
    const [tileWest = 0, tileSouth = 0, tileEast = 0, tileNorth = 0] =
      grid.getTileCoordExtent(tileCoord);
    if (url !== undefined) tiles.push({ url, extent: [tileWest, tileSouth, tileEast, tileNorth] });
  });
  return { tiles, metresPerPx: resolution / scale };
}

// A tile that fails to load leaves its part of the art empty. Each tile is decoded into a bitmap of
// the mirror's own, closed once drawn: the tile layers may close theirs at any time.
async function coarseArt(
  extent: Extent,
  { tiles, metresPerPx }: { readonly tiles: ReadonlyArray<ArtTile>; readonly metresPerPx: number },
  signal: AbortSignal,
): Promise<HTMLCanvasElement> {
  const [west, south, east, north] = extent;
  const art = canvasOf((east - west) / metresPerPx, (north - south) / metresPerPx);
  const drawing = context(art);
  await Promise.all(
    tiles.map(({ url, extent: [tileWest, tileSouth, tileEast, tileNorth] }) =>
      tileBitmap(url, signal).then(
        (image) => {
          if (signal.aborted) return;
          drawing.drawImage(
            image,
            (tileWest - west) / metresPerPx,
            (north - tileNorth) / metresPerPx,
            (tileEast - tileWest) / metresPerPx,
            (tileNorth - tileSouth) / metresPerPx,
          );
        },
        () => {},
      ),
    ),
  );
  return art;
}

// The art and its mirror images in a 2 × 2 block, blurred with its neighbours round it, so the block
// repeats into an endless mirrored plane without a seam.
function mirroredBlock(art: HTMLCanvasElement): HTMLCanvasElement {
  const { width, height } = art;
  const blur = BLUR_SHARE * Math.max(width, height);
  const pad = "filter" in CanvasRenderingContext2D.prototype ? Math.ceil(3 * blur) : 0;
  let source = art;
  if (pad === 0) {
    // Without canvas filters, halve in stages. One large reduction samples isolated pixels.
    while (Math.max(source.width, source.height) > 1 / (2 * BLUR_SHARE)) {
      const smaller = canvasOf(source.width / 2, source.height / 2);
      context(smaller).drawImage(source, 0, 0, smaller.width, smaller.height);
      if (source !== art) source.width = 0;
      source = smaller;
    }
  }
  const columns = Math.ceil(pad / width);
  const rows = Math.ceil(pad / height);
  const plane = canvasOf(2 * width + 2 * pad, 2 * height + 2 * pad);
  const drawing = context(plane);
  for (let column = -columns; column < 2 + columns; column++) {
    for (let row = -rows; row < 2 + rows; row++) {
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
      drawing.drawImage(source, 0, 0, width, height);
    }
  }
  if (pad === 0) return plane;
  const block = canvasOf(2 * width, 2 * height);
  const blurred = context(block);
  blurred.filter = `blur(${blur}px)`;
  blurred.drawImage(plane, -pad, -pad);
  plane.width = 0;
  return block;
}

function fadeStrip(
  art: CanvasRenderingContext2D,
  edge: number,
  length: number,
  span: number,
  vertical: boolean,
): void {
  if (length === 0) return;
  const end = edge + length;
  const gradient = vertical
    ? art.createLinearGradient(0, edge, 0, end)
    : art.createLinearGradient(edge, 0, end, 0);
  gradient.addColorStop(0, "black");
  gradient.addColorStop(1, "transparent");
  art.fillStyle = gradient;
  // Tile clipping rounds to a device pixel. Start outside that rounded edge.
  const start = edge - Math.sign(length);
  if (vertical) art.fillRect(0, start, span, end - start);
  else art.fillRect(start, 0, end - start, span);
}

class MirrorLayer extends Layer {
  readonly #extent: Extent;
  readonly #element = document.createElement("div");
  readonly #canvas = document.createElement("canvas");
  #fade: ((event: RenderEvent) => void) | undefined;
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
    this.#fade = undefined;
  }

  fadeArt(event: RenderEvent): void {
    this.#fade?.(event);
  }

  override render(frameState: FrameState | null): HTMLElement | null {
    this.#fade = undefined;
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
    const w = width / COARSENESS;
    const h = height / COARSENESS;
    const westFade = fadeWidth(left, right - left);
    const eastFade = fadeWidth(w - right, right - left);
    const northFade = fadeWidth(top, bottom - top);
    const southFade = fadeWidth(h - bottom, bottom - top);
    // Tile layers share their canvas with plans and vectors. Only fade the art, before
    // OpenLayers draws those features, even when decluttering defers all the drawing.
    const frame = frameState.index;
    this.#fade = ({ context: art, frameState: state }) => {
      if (state?.index !== frame || !(art instanceof CanvasRenderingContext2D)) return;
      art.save();
      const scale = state.pixelRatio * COARSENESS;
      art.scale(scale, scale);
      art.globalCompositeOperation = "destination-out";
      fadeStrip(art, left, westFade, h, false);
      fadeStrip(art, right, -eastFade, h, false);
      fadeStrip(art, top, northFade, w, true);
      fadeStrip(art, bottom, -southFade, w, true);
      art.restore();
    };
    // Allow half a sample for the browser's interpolation at the inner edge of the fade.
    const holeLeft = Math.ceil(left + westFade + 0.5);
    const holeTop = Math.ceil(top + northFade + 0.5);
    const holeRight = Math.floor(right - eastFade - 0.5);
    const holeBottom = Math.floor(bottom - southFade - 0.5);
    if (holeRight > holeLeft && holeBottom > holeTop)
      drawing.rect(holeLeft, holeTop, holeRight - holeLeft, holeBottom - holeTop);
    drawing.fill("evenodd");
    return this.#element;
  }
}

// Unmanaged, so the mirrors stay out of the map's layer list, its hits and the accessibility tree
// (docs/ui.md section 6.6, Mirrors). Returns the function that removes them.
export function addMirrors(map: OlMap, region: LoadedRegion): () => void {
  const extent = layerExtent(region.manifest);
  const source = coarseTiles(region, extent);
  if (source === undefined) return () => {};
  // Held from the start: the tile layers or the overview inset may fetch the same tiles first.
  const release = holdTileBytes(source.tiles.map(({ url }) => url));
  const loading = new AbortController();
  const finish = () => {
    loading.abort();
    release();
  };
  const layer = new MirrorLayer(extent);
  const art = map.getAllLayers().filter((base) => base instanceof TileLayer);
  const fades = art.map((base) =>
    base.on("postrender", (event) => {
      const view = event.frameState?.viewState;
      if (view && base === art.findLast((tile) => inView(tile.getLayerState(), view)))
        layer.fadeArt(event);
    }),
  );
  let removed = false;
  let started = false;
  // After the first complete frame, like the next zoom levels (docs/ui.md section 6.6): no blurred
  // image shows before the map, and the coarsest tiles are in the cache by then.
  const prepare = () => {
    if (removed) return;
    started = true;
    coarseArt(extent, source, loading.signal).then((art) => {
      finish();
      if (removed) return;
      const block = mirroredBlock(art);
      layer.show(block, { width: art.width, height: art.height });
      art.width = 0;
      block.width = 0;
    }, finish);
  };
  // Unmanaged layers stay live when 3D hides the artwork. Detach but keep the baked pattern.
  const group = map.getLayerGroup();
  const followArt = () => {
    const visible = group.getVisible();
    layer.setMap(visible ? map : null);
    if (!visible) map.un("rendercomplete", prepare);
    else if (!started) map.once("rendercomplete", prepare);
  };
  followArt();
  const visibility = group.on("change:visible", followArt);
  return () => {
    removed = true;
    finish();
    unByKey(visibility);
    map.un("rendercomplete", prepare);
    unByKey(fades);
    layer.setMap(null);
    layer.release();
    layer.dispose();
  };
}
