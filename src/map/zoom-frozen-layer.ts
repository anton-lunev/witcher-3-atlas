import { buffer, containsExtent, type Extent, getCenter, getHeight, getWidth } from "ol/extent";
import type { FeatureLike } from "ol/Feature";
import type OlMap from "ol/Map";
import type { FrameState } from "ol/Map";
import VectorLayer, { type Options } from "ol/layer/Vector";
import type CanvasVectorLayerRenderer from "ol/renderer/canvas/VectorLayer";
import type VectorSource from "ol/source/Vector";
import ViewHint from "ol/ViewHint";
import { FastPinRenderer } from "./fast-pin-renderer.ts";
import { INDOOR_OVERLAY, OBJECTIVE_OVERLAY, PIN_OVERLAY } from "./layer-order.ts";

// The map property set while the GL pin layer draws the pin layers and the indoor plans (gl/scene.ts).
export const GL_DRAWS_PINS = "atlas:gl-pins";
// The map property set while the GL quest layer draws the quest marks (gl/quests.ts).
export const GL_DRAWS_QUESTS = "atlas:gl-quests";
// The map property set while the GL layer draws the ordinary and fast-travel names (gl/names.ts).
export const GL_DRAWS_NAMES = "atlas:gl-names";
// A name layer's kind: "under" (ordinary), "over" (fast travel) or "lit" (hovered or selected).
export const NAME_KIND = "atlas:name-kind";
// The map property holding the GL layer's hit test of the names it draws.
export const GL_NAME_AT = "atlas:gl-name-at";

// The place name the GL layer draws under a CSS px of the map, while it draws the names.
export function glNameAt(map: OlMap, pixel: ReadonlyArray<number>): FeatureLike | undefined {
  const at: unknown = map.get(GL_NAME_AT);
  if (map.get(GL_DRAWS_NAMES) !== true || typeof at !== "function") return undefined;
  return (at as (pixel: ReadonlyArray<number>) => FeatureLike | undefined)(pixel);
}

// Built ahead on a pan's exposed edges, in CSS px (docs/ui.md section 7.2).
const PAN_LOOKAHEAD = 512;

// Reuse styles within a zoom step but cover the current extent, or a zoom out reveals blank
// edges. A pinch can reuse a build only when the regroup keys match (docs/ui.md 7.2).
export class ZoomFrozenLayer<
  Feature extends FeatureLike,
  Source extends VectorSource<Feature> = VectorSource<Feature>,
> extends VectorLayer<Source, Feature> {
  readonly #step: number;
  readonly #regroup: ((resolution: number) => number) | undefined;
  #built: number | undefined;
  #index = -1;
  #last: number | undefined;
  // The extent the frozen build covers; a zoom out builds it twice the frame's size.
  #cover: Extent | undefined;

  constructor(
    options: Options<Source, Feature>,
    step = Number.POSITIVE_INFINITY,
    regroup?: (resolution: number) => number,
  ) {
    super(options);
    this.#step = step;
    this.#regroup = regroup;
  }

  // The resolution the layer's features are styled and clustered at in this frame.
  builtResolution(): number | undefined {
    return this.#built;
  }

  override getUpdateWhileAnimating(): boolean {
    return true;
  }

  override createRenderer(): CanvasVectorLayerRenderer {
    return this.getDeclutter() ? super.createRenderer() : new FastPinRenderer(this);
  }

  // Drawn by a GL layer instead of OpenLayers' canvas.
  drawnByGl(): boolean {
    const map = this.getMapInternal();
    const overlay: unknown = this.get("overlay");
    if (overlay === PIN_OVERLAY || overlay === INDOOR_OVERLAY)
      return map?.get(GL_DRAWS_PINS) === true;
    if (overlay === OBJECTIVE_OVERLAY) return map?.get(GL_DRAWS_QUESTS) === true;
    const kind: unknown = this.get(NAME_KIND);
    return (kind === "under" || kind === "over") && map?.get(GL_DRAWS_NAMES) === true;
  }

  // The resolution the frame styles and groups at, as `render` freezes it; the GL layer draws with it.
  glResolution(frameState: FrameState): number {
    return this.#freeze(frameState).frozen;
  }

  #freeze(frameState: FrameState) {
    const { viewState, viewHints, index } = frameState;
    const { resolution } = viewState;
    // A layer out of its resolution range is not rendered, so its last build is stale.
    const skipped = index !== this.#index + 1;
    this.#index = index;
    const animating = (viewHints[ViewHint.ANIMATING] ?? 0) > 0;
    const moving = animating || (viewHints[ViewHint.INTERACTING] ?? 0) > 0;
    const built = this.#built;
    const panning = !skipped && built === resolution && moving;
    const kept =
      built !== undefined &&
      (built === resolution ||
        (animating && Math.abs(Math.log2(resolution / built)) < this.#step) ||
        (this.#regroup !== undefined && this.#regroup(resolution) === this.#regroup(built)));
    const frozen = skipped || !moving || !kept ? resolution : built;
    this.#built = frozen;
    const zoomingOut = moving && this.#last !== undefined && resolution > this.#last;
    this.#last = resolution;
    return { frozen, panning, zoomingOut };
  }

  // OpenLayers 10.11.0's Layer.render with a frozen resolution for prepareFrame: recheck on upgrade.
  override render(frameState: FrameState | null, target: HTMLElement): HTMLElement | null {
    if (frameState === null) return super.render(frameState, target);
    if (this.drawnByGl()) return null;
    const { viewState, extent } = frameState;
    const { resolution } = viewState;
    const { frozen, panning, zoomingOut } = this.#freeze(frameState);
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
    } else if (frozen === resolution && !zoomingOut) this.#cover = extent;
    else {
      // A zoom out built anew mid-gesture covers twice the frame too, or its next frame builds again.
      if (
        frozen === resolution ||
        this.#cover === undefined ||
        !containsExtent(this.#cover, extent)
      ) {
        const [x = 0, y = 0] = getCenter(extent);
        const width = getWidth(extent);
        const height = getHeight(extent);
        this.#cover = [x - width, y - height, x + width, y + height];
      }
      prepared = {
        ...frameState,
        extent: this.#cover,
        viewState: { ...viewState, resolution: frozen },
      };
    }
    if (!renderer.prepareFrame(prepared)) return null;
    this.rendered = true;
    return renderer.renderFrame(frameState, target);
  }
}
