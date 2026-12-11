import type { FeatureLike } from "ol/Feature";
import type { FrameState } from "ol/Map";
import VectorLayer from "ol/layer/Vector";
import type VectorSource from "ol/source/Vector";
import ViewHint from "ol/ViewHint";

// Rebuilt on every frame of a pan, kept as drawn while a zoom animates and rebuilt once it lands
// (docs/ui.md section 7.2): OpenLayers' `updateWhileAnimating` cannot tell the two apart.
export class ZoomFrozenLayer<
  Feature extends FeatureLike,
  Source extends VectorSource<Feature> = VectorSource<Feature>,
> extends VectorLayer<Source, Feature> {
  #built: number | undefined;
  #panning = false;

  override getUpdateWhileAnimating(): boolean {
    return this.#panning;
  }

  override render(frameState: FrameState | null, target: HTMLElement): HTMLElement | null {
    if (frameState !== null) {
      const { resolution } = frameState.viewState;
      this.#panning = resolution === this.#built;
      if (this.#panning || (frameState.viewHints[ViewHint.ANIMATING] ?? 0) === 0) {
        this.#built = resolution;
      }
    }
    return super.render(frameState, target);
  }
}
