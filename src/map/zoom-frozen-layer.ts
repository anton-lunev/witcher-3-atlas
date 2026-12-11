import type { FeatureLike } from "ol/Feature";
import type { FrameState } from "ol/Map";
import VectorLayer, { type Options } from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import ViewHint from "ol/ViewHint";

// Built at the resolution of the last frame at rest while a zoom animates, so it neither
// reclusters nor places names mid-zoom, yet built again for the frame's extent once the view
// leaves the drawn one, so a zoom out shows the pins and names it uncovers (docs/ui.md 7.2).
// `step`: octaves of zoom after which it is built at the frame's resolution after all.
export class ZoomFrozenLayer<
  Feature extends FeatureLike,
  Source extends VectorSource<Feature> = VectorSource<Feature>,
> extends VectorLayer<Source, Feature> {
  readonly #step: number;
  #built: number | undefined;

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

  override render(frameState: FrameState | null, target: HTMLElement): HTMLElement | null {
    if (frameState === null) return super.render(frameState, target);
    const { viewState, viewHints } = frameState;
    const { resolution } = viewState;
    if (
      this.#built === undefined ||
      (viewHints[ViewHint.ANIMATING] ?? 0) === 0 ||
      Math.abs(Math.log2(resolution / this.#built)) >= this.#step
    ) {
      this.#built = resolution;
    }
    const renderer = this.getRenderer();
    if (renderer === null) return null;
    const prepared =
      this.#built === resolution
        ? frameState
        : { ...frameState, viewState: { ...viewState, resolution: this.#built } };
    if (!renderer.prepareFrame(prepared)) return null;
    this.rendered = true;
    return renderer.renderFrame(frameState, target);
  }
}
