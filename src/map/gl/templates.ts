import ImageState from "ol/ImageState";
import type ImageStyle from "ol/style/Image";
import { pinArtEpoch } from "../features.ts";
import type { Atlas, ImageSource } from "./atlas.ts";
import type { SpriteBackend } from "./backend.ts";
import type { Template } from "./instances.ts";

// Image styles as atlas sprites, drawn as OpenLayers' Executor draws an image style
// (pin-motion.ts extractBlits), in device px. An image still loading reports back once it loads.
export class Templates {
  readonly #atlas: Atlas;
  readonly #backend: SpriteBackend;
  readonly #loaded: () => void;
  readonly #known = new WeakMap<ImageStyle, { t: Template; at: string }>();
  readonly #waiting = new Map<ImageStyle, () => void>();
  pixelRatio = 1;
  // Images that finished loading since the layer started: a list made before may lack them.
  loads = 0;

  constructor(atlas: Atlas, backend: SpriteBackend, loaded: () => void) {
    this.#atlas = atlas;
    this.#backend = backend;
    this.#loaded = loaded;
  }

  // What a template depends on besides its image: the atlas, the context, the art and the ratio.
  key(): string {
    return `${this.#atlas.generation}|${this.#backend.generation}|${pinArtEpoch()}|${this.pixelRatio}`;
  }

  of(image: ImageStyle): Template | undefined {
    const at = this.key();
    const known = this.#known.get(image);
    if (known?.at === at) return known.t;
    if (image.getImageState() === ImageState.ERROR) return undefined;
    if (image.getImageState() !== ImageState.LOADED) {
      if (!this.#waiting.has(image)) {
        const loaded = () => {
          if (image.getImageState() === ImageState.LOADING) return;
          image.unlistenImageChange(loaded);
          this.#waiting.delete(image);
          this.loads += 1;
          this.#loaded();
        };
        this.#waiting.set(image, loaded);
        image.listenImageChange(loaded);
        image.load();
      }
      return undefined;
    }
    const pr = this.pixelRatio;
    const source = image.getImage(pr) as ImageSource;
    const ratio = image.getPixelRatio(pr);
    const [scaleX = 1, scaleY = 1] = image.getScaleArray();
    const [sizeX = 0, sizeY = 0] = image.getSize() ?? [];
    const [anchorX = 0, anchorY = 0] = image.getAnchor() ?? [];
    const [originX = 0, originY = 0] = image.getOrigin() ?? [];
    const sx = (scaleX * pr) / ratio;
    const sy = (scaleY * pr) / ratio;
    const w = sizeX * ratio;
    const h = sizeY * ratio;
    const width = Math.round(w * sx);
    const height = Math.round(h * sy);
    const slot = this.#atlas.slot(source, [originX, originY, w, h], width, height, pinArtEpoch());
    if (slot === undefined) return undefined;
    const t: Template = {
      left: -anchorX * ratio * sx,
      top: -anchorY * ratio * sy,
      width,
      height,
      page: slot.page,
      x: slot.x,
      y: slot.y,
      opacity: image.getOpacity(),
    };
    this.#known.set(image, { t, at });
    return t;
  }

  release(): void {
    for (const [image, listener] of this.#waiting) image.unlistenImageChange(listener);
    this.#waiting.clear();
  }
}
