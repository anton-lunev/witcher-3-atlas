import { easeOut } from "ol/easing";
import { noModifierKeys, targetNotEditable } from "ol/events/condition";
import DragPan from "ol/interaction/DragPan";
import Kinetic from "ol/Kinetic";
import MapBrowserEvent from "ol/MapBrowserEvent";
import { onZoomEnd, prefersReducedMotion } from "./motion.ts";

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
  #sampling = false;

  override handleEvent(event: MapBrowserEvent): boolean {
    // OpenLayers 10.11.0 skips handleDownEvent for a second finger during a drag.
    if (event.type === "pointerdown") {
      this.#kinetic.begin();
      this.#sampling = false;
    }
    return super.handleEvent(event);
  }

  override handleDragEvent(event: MapBrowserEvent): void {
    const single = this.targetPointers.length === 1;
    if (single && this.#sampling) {
      const [x = 0, y = 0] = event.pixel;
      this.#kinetic.update(x, y);
    }
    this.#sampling = single;
    super.handleDragEvent(event);
  }

  override handleUpEvent(event: MapBrowserEvent): boolean {
    if (this.targetPointers.length > 0) {
      this.#kinetic.begin();
      this.#sampling = false;
    } else if (
      event.originalEvent.type === "pointerup" &&
      this.#sampling &&
      this.#kinetic.end() &&
      !prefersReducedMotion()
    ) {
      this.#fling(event);
    }
    return super.handleUpEvent(event);
  }

  #fling(event: MapBrowserEvent): void {
    const map = event.map;
    const view = map.getView();
    const center = view.getCenterInternal();
    const resolution = view.getResolution();
    if (!center || !resolution) return;
    const distance = this.#kinetic.getDistance();
    // A pinch may have changed the resolution since the map's last pixel transform.
    const angle = this.#kinetic.getAngle() - view.getRotation();
    const [x = 0, y = 0] = center;
    const target = view.getConstrainedCenter([
      x - distance * resolution * Math.cos(angle),
      y + distance * resolution * Math.sin(angle),
    ]);
    if (!target) return;
    const [tx = x, ty = y] = target;
    const travel = Math.hypot(tx - x, ty - y) / resolution;
    if (travel === 0) return;
    view.animateInternal({
      center: target,
      duration: flingDuration(travel, MIN_VELOCITY - DECAY * distance),
      easing: easeOut,
    });
    // OpenLayers 10.11.0 KeyboardPan starts a parallel animation that the older throw overwrites.
    const interrupt = (input: unknown) => {
      if (
        input instanceof MapBrowserEvent &&
        input.originalEvent instanceof KeyboardEvent &&
        input.originalEvent.key.startsWith("Arrow") &&
        noModifierKeys(input) &&
        targetNotEditable(input)
      )
        view.cancelAnimations();
    };
    map.addEventListener("keydown", interrupt);
    onZoomEnd(view, () => map.removeEventListener("keydown", interrupt));
  }
}
