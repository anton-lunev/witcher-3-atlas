import { easeOut } from "ol/easing";
import DragPan from "ol/interaction/DragPan";
import { centroid } from "ol/interaction/Pointer";
import Kinetic from "ol/Kinetic";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import { prefersReducedMotion } from "./motion.ts";

// OpenLayers' drag defaults: decay in px/ms², slowest fling in px/ms, sample window in ms.
const DECAY = -0.005;
const MIN_VELOCITY = 0.05;
const WINDOW_MS = 100;
// The shortest fling (docs/ui.md section 8).
const FLING_MIN_MS = 180;

// easeOut leaves at three times its mean speed, so this length leaves at the release's speed.
export const flingDuration = (distance: number, velocity: number): number =>
  Math.max(FLING_MIN_MS, (3 * distance) / velocity);

// OpenLayers' DragPan flings for 500 ms whatever the throw: a fast one lurches ahead, a gentle one brakes.
// This one goes as far, for as long as keeps the release's speed (docs/ui.md section 8).
export class SmoothDragPan extends DragPan {
  readonly #kinetic = new Kinetic(DECAY, MIN_VELOCITY, WINDOW_MS);
  #pointers = 0;
  #noFling = false;

  override handleDownEvent(event: MapBrowserEvent): boolean {
    const handled = super.handleDownEvent(event);
    if (handled) {
      this.#kinetic.begin();
      this.#pointers = 0;
      this.#noFling = this.targetPointers.length > 1;
    }
    return handled;
  }

  override handleDragEvent(event: MapBrowserEvent): void {
    const [x = 0, y = 0] = event.map.getEventPixel(centroid(this.targetPointers));
    // As DragPan: a change of finger count starts the sample again.
    if (this.targetPointers.length === this.#pointers) this.#kinetic.update(x, y);
    else this.#kinetic.begin();
    this.#pointers = this.targetPointers.length;
    super.handleDragEvent(event);
  }

  override handleUpEvent(event: MapBrowserEvent): boolean {
    if (this.targetPointers.length > 0) this.#kinetic.begin();
    else if (!this.#noFling && this.#kinetic.end() && !prefersReducedMotion()) this.#fling(event);
    return super.handleUpEvent(event);
  }

  #fling(event: MapBrowserEvent): void {
    const map = event.map;
    const view = map.getView();
    const center = view.getCenterInternal();
    const pixel = center && map.getPixelFromCoordinateInternal(center);
    if (!pixel) return;
    const distance = this.#kinetic.getDistance();
    const angle = this.#kinetic.getAngle();
    const [x = 0, y = 0] = pixel;
    const target = map.getCoordinateFromPixelInternal([
      x - distance * Math.cos(angle),
      y - distance * Math.sin(angle),
    ]);
    if (!target) return;
    view.animateInternal({
      center: view.getConstrainedCenter(target),
      duration: flingDuration(distance, MIN_VELOCITY - DECAY * distance),
      easing: easeOut,
    });
  }
}
