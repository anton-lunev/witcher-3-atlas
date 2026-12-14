import { buffer, containsExtent, type Extent, getCenter, getHeight, getWidth } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import type { FrameState } from "ol/Map";
import VectorLayer, { type Options } from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import ViewHint from "ol/ViewHint";

// Extra screen px built ahead on exposed pan edges so a drag and its fling stay in one replay.
const PAN_LOOKAHEAD = 512;

// Styled at the zoom's start resolution while it animates or interacts, or again each `step`
// octaves, but drawn for the frame's extent, so a zoom out shows what it uncovers (docs/ui.md 7.2).
export class ZoomFrozenLayer<
  Feature extends FeatureLike,
  Source extends VectorSource<Feature> = VectorSource<Feature>,
> extends VectorLayer<Source, Feature> {
  readonly #step: number;
  #built: number | undefined;
  #index = -1;
  // The extent the frozen build covers; a zoom out builds it twice the frame's size.
  #cover: Extent | undefined;

  constructor(options: Options<Source, Feature>, step = Number.POSITIVE_INFINITY) {
    super(options);
    this.#step = step;
  }

  // The resolution the layer's features are styled and clustered at in this frame.
  builtResolution(): number | undefined {
    return this.#built;
  }

  override getUpdateWhileAnimating(): boolean {
    return true;
  }

  // OpenLayers 10.11's Layer.render with a frozen resolution for prepareFrame: recheck on upgrade.
  override render(frameState: FrameState | null, target: HTMLElement): HTMLElement | null {
    if (frameState === null) return super.render(frameState, target);
    const { viewState, viewHints, extent, index } = frameState;
    const { resolution } = viewState;
    // A layer out of its resolution range is not rendered, so its last build is stale.
    const skipped = index !== this.#index + 1;
    this.#index = index;
    const moving =
      (viewHints[ViewHint.ANIMATING] ?? 0) > 0 || (viewHints[ViewHint.INTERACTING] ?? 0) > 0;
    const panning = !skipped && this.#built === resolution && moving;
    if (
      this.#built === undefined ||
      skipped ||
      !moving ||
      (this.#built !== resolution && Math.abs(Math.log2(resolution / this.#built)) >= this.#step)
    ) {
      this.#built = resolution;
    }
    const renderer = this.getRenderer();
    if (renderer === null || extent === null) return null;
    let prepared = frameState;
    if (panning) {
      // OpenLayers adds its normal buffer on all sides. Only look ahead on newly exposed
      // edges, or every frame also replays a second buffer of pins behind the pan.
      const previous = this.#cover;
      if (previous === undefined || !containsExtent(previous, extent)) {
        const ahead = buffer(extent, PAN_LOOKAHEAD * resolution);
        this.#cover = extent.map((edge, index) => {
          const old = previous?.[index] ?? edge;
          const exposed = index < 2 ? edge < old : edge > old;
          return exposed ? (ahead[index] ?? edge) : edge;
        });
      }
      prepared = { ...frameState, extent: this.#cover ?? extent };
    } else if (this.#built === resolution) this.#cover = extent;
    else {
      if (this.#cover === undefined || !containsExtent(this.#cover, extent)) {
        const [x = 0, y = 0] = getCenter(extent);
        const width = getWidth(extent);
        const height = getHeight(extent);
        this.#cover = [x - width, y - height, x + width, y + height];
      }
      prepared = {
        ...frameState,
        extent: this.#cover,
        viewState: { ...viewState, resolution: this.#built },
      };
    }
    if (!renderer.prepareFrame(prepared)) return null;
    this.rendered = true;
    return renderer.renderFrame(frameState, target);
  }
}
