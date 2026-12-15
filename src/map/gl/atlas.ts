import { MAX_PAGES, PAGE_SIZE, type SpriteBackend, type TexelSource } from "./backend.ts";

export type ImageSource = HTMLCanvasElement | HTMLImageElement | ImageBitmap;

export interface Slot {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  // Device px the slot holds, which is the size the sprite draws at.
  readonly width: number;
  readonly height: number;
}

interface Entry {
  readonly slot: Slot;
  epoch: number;
}

interface Shelf {
  x: number;
  y: number;
  height: number;
}

// Shelf packing with a one-texel gutter, so linear sampling never pulls in a neighbour. A full page
// opens the next; when every page is full the atlas reports it and the scene starts over once.
export class Atlas {
  readonly #backend: SpriteBackend;
  #entries = new WeakMap<object, Map<string, Entry>>();
  #shelves: Array<Shelf> = [];
  // Bumped when the atlas starts over; every sprite placed before must be placed again.
  generation = 0;
  full = false;

  constructor(backend: SpriteBackend) {
    this.#backend = backend;
  }

  get pages(): number {
    return this.#shelves.length;
  }

  reset(): void {
    this.#entries = new WeakMap();
    this.#shelves = [];
    this.full = false;
    this.generation += 1;
  }

  // The source's crop at the drawn device size. A crop drawn scaled is rasterised through Canvas2D
  // at that size first, so its pixels are the ones OpenLayers' drawImage gives. A canvas drawn into
  // later (a portrait that loads) is copied again when `epoch` moves on.
  slot(
    image: ImageSource,
    crop: readonly [number, number, number, number],
    width: number,
    height: number,
    epoch: number,
  ): Slot | undefined {
    if (width <= 0 || height <= 0 || width > PAGE_SIZE - 2 || height > PAGE_SIZE - 2)
      return undefined;
    const key = `${crop.join(",")}|${width}x${height}`;
    let list = this.#entries.get(image);
    const known = list?.get(key);
    if (known !== undefined) {
      if (known.epoch !== epoch && image instanceof HTMLCanvasElement) {
        const { page, x, y } = known.slot;
        this.#backend.writeAtlas(page, x, y, rasterOf(image, crop, width, height));
      }
      known.epoch = epoch;
      return known.slot;
    }
    const placed = this.#place(width, height);
    if (placed === undefined) {
      this.full = true;
      return undefined;
    }
    this.#backend.writeAtlas(placed.page, placed.x, placed.y, rasterOf(image, crop, width, height));
    if (list === undefined) {
      list = new Map();
      this.#entries.set(image, list);
    }
    list.set(key, { slot: placed, epoch });
    return placed;
  }

  #place(width: number, height: number): Slot | undefined {
    for (let page = 0; page < MAX_PAGES; page++) {
      let shelf = this.#shelves[page];
      if (shelf === undefined) {
        shelf = { x: 0, y: 0, height: 0 };
        this.#shelves[page] = shelf;
      }
      if (shelf.x + width + 2 > PAGE_SIZE) {
        shelf.x = 0;
        shelf.y += shelf.height + 2;
        shelf.height = 0;
      }
      if (shelf.y + height + 2 > PAGE_SIZE) continue;
      const slot = { page, x: shelf.x + 1, y: shelf.y + 1, width, height };
      shelf.x += width + 2;
      shelf.height = Math.max(shelf.height, height);
      return slot;
    }
    return undefined;
  }
}

let scratch: CanvasRenderingContext2D | undefined;

// Chrome rasterises an SVG <img> differently for a WebGL upload than for a Canvas2D draw, so every
// image but an exact canvas or bitmap crop goes through Canvas2D.
function rasterOf(
  image: ImageSource,
  [x, y, w, h]: readonly [number, number, number, number],
  width: number,
  height: number,
): TexelSource {
  const exact = x === 0 && y === 0 && w === width && h === height;
  if (
    exact &&
    image.width === width &&
    image.height === height &&
    !(image instanceof HTMLImageElement)
  )
    return image;
  if (scratch === undefined) {
    const context = document.createElement("canvas").getContext("2d");
    if (context === null) throw new Error("a canvas without a 2d context");
    scratch = context;
  }
  scratch.canvas.width = width;
  scratch.canvas.height = height;
  scratch.drawImage(image, x, y, w, h, 0, 0, width, height);
  return scratch.canvas;
}
