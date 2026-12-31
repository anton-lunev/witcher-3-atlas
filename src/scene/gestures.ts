import { easeOut } from "ol/easing";
import { targetNotEditable } from "ol/events/condition";
import PointerInteraction from "ol/interaction/Pointer";
import Kinetic from "ol/Kinetic";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import { prefersReducedMotion } from "../map/motion.ts";
import { flingDuration } from "../map/smooth-drag-pan.ts";

export interface SceneCamera {
  // Metres the ground moves under the pointer between two pixels.
  readonly shift: (
    from: readonly [number, number],
    to: readonly [number, number],
  ) => readonly [number, number];
  readonly orbit: (turn: number, tilt: number) => void;
  // One step of the keyboard, eased.
  readonly step: (turn: number, tilt: number) => void;
  readonly begin: () => void;
  readonly end: () => void;
}

type Hand = "pan" | "orbit" | "pinch";

const TURN_PER_PIXEL = 0.4;
const TILT_PER_PIXEL = 0.29;
const TURN_STEP = 15;
const TILT_STEP = 10;
const KEY_PAN = 128;
const KEY_PAN_MS = 100;
// OpenLayers' drag defaults, as in the 2D map's own drag.
const DECAY = -0.005;
const MIN_VELOCITY = 0.05;
const WINDOW_MS = 100;

interface Touch {
  readonly x: number;
  readonly y: number;
  readonly span: number;
  readonly angle: number;
  readonly count: number;
}

const touchOf = (pointers: ReadonlyArray<PointerEvent>): Touch => {
  const [first, second] = pointers;
  if (first === undefined || second === undefined)
    return {
      x: first?.clientX ?? 0,
      y: first?.clientY ?? 0,
      span: 1,
      angle: 0,
      count: pointers.length,
    };
  const x = pointers.reduce((sum, { clientX }) => sum + clientX, 0) / pointers.length;
  const y = pointers.reduce((sum, { clientY }) => sum + clientY, 0) / pointers.length;
  const dx = second.clientX - first.clientX;
  const dy = second.clientY - first.clientY;
  return {
    x,
    y,
    span: Math.max(1, Math.hypot(dx, dy)),
    angle: (Math.atan2(dy, dx) * 180) / Math.PI,
    count: pointers.length,
  };
};

// One finger or the left button moves the ground, the right button or Shift orbits, and two
// fingers pinch, turn and tilt.
export class SceneGestures extends PointerInteraction {
  readonly #camera: SceneCamera;
  readonly #kinetic = new Kinetic(DECAY, MIN_VELOCITY, WINDOW_MS);
  #hand: Hand = "pan";
  #last: Touch | undefined;
  #left = 0;
  #top = 0;
  #moved = false;

  constructor(camera: SceneCamera) {
    // As DragPan, so that a double click still reaches its own interaction.
    super({ stopDown: () => false });
    this.#camera = camera;
  }

  get active(): boolean {
    return this.#moved;
  }

  override handleEvent(event: MapBrowserEvent): boolean {
    const original = event.originalEvent;
    if (original instanceof KeyboardEvent && original.type === "keydown")
      return this.#key(event, original);
    return super.handleEvent(event);
  }

  #key(
    event: MapBrowserEvent,
    { key, shiftKey, altKey, ctrlKey, metaKey }: KeyboardEvent,
  ): boolean {
    const across = key === "ArrowRight" ? 1 : key === "ArrowLeft" ? -1 : 0;
    const up = key === "ArrowUp" ? 1 : key === "ArrowDown" ? -1 : 0;
    if ((across === 0 && up === 0) || altKey || ctrlKey || metaKey || !targetNotEditable(event))
      return true;
    event.originalEvent.preventDefault();
    if (shiftKey) {
      this.#camera.step(across * TURN_STEP, up * TILT_STEP);
      return false;
    }
    const view = event.map.getView();
    const [width = 0, height = 0] = event.map.getSize() ?? [];
    const [x = 0, y = 0] = view.getCenter() ?? [];
    const [dx, dy] = this.#camera.shift(
      [width / 2 + across * KEY_PAN, height / 2 - up * KEY_PAN],
      [width / 2, height / 2],
    );
    const center = [x + dx, y + dy];
    view.cancelAnimations();
    if (prefersReducedMotion()) view.setCenter(center);
    else view.animate({ center, duration: KEY_PAN_MS });
    return false;
  }

  override handleDownEvent(event: MapBrowserEvent): boolean {
    const original = event.originalEvent;
    if (!(original instanceof PointerEvent)) return false;
    const view = event.map.getView();
    if (view.getAnimating()) view.cancelAnimations();
    this.#hand = original.button === 2 || original.shiftKey || original.ctrlKey ? "orbit" : "pan";
    this.#last = this.#hand === "pan" ? touchOf(this.targetPointers) : undefined;
    this.#moved = false;
    this.#kinetic.begin();
    return original.button === 0 || original.button === 2;
  }

  override handleDragEvent(event: MapBrowserEvent): void {
    const now = touchOf(this.targetPointers);
    const last = this.#last;
    this.#last = now;
    if (!this.#moved) {
      // Read once before closing hover cards, which can otherwise force layout on a drag.
      const bounds = event.map.getViewport()?.getBoundingClientRect();
      this.#left = bounds?.left ?? 0;
      this.#top = bounds?.top ?? 0;
      this.#moved = true;
      event.map.getView().beginInteraction();
      this.#camera.begin();
    }
    if (last === undefined || last.count !== now.count) {
      this.#kinetic.begin();
      return;
    }
    const view = event.map.getView();
    const hand: Hand = now.count > 1 ? "pinch" : this.#hand;
    if (hand === "pan") {
      this.#kinetic.update(now.x, now.y);
      const [dx, dy] = this.#camera.shift(
        [last.x - this.#left, last.y - this.#top],
        [now.x - this.#left, now.y - this.#top],
      );
      view.adjustCenter([dx, dy]);
    } else if (hand === "orbit")
      this.#camera.orbit((now.x - last.x) * TURN_PER_PIXEL, (last.y - now.y) * TILT_PER_PIXEL);
    else {
      const twist = ((now.angle - last.angle + 540) % 360) - 180;
      view.adjustResolution(
        last.span / now.span,
        event.map.getCoordinateFromPixel([now.x - this.#left, now.y - this.#top]),
      );
      this.#camera.orbit(-twist, (last.y - now.y) * TILT_PER_PIXEL);
    }
  }

  override handleUpEvent(event: MapBrowserEvent): boolean {
    if (this.targetPointers.length > 0) {
      this.#last = undefined;
      return true;
    }
    if (!this.#moved) return false;
    this.#moved = false;
    const view = event.map.getView();
    if (
      this.#hand === "pan" &&
      this.#last?.count === 1 &&
      event.originalEvent.type === "pointerup" &&
      this.#kinetic.end() &&
      !prefersReducedMotion()
    )
      this.#fling(event);
    view.endInteraction();
    this.#camera.end();
    return false;
  }

  #fling(event: MapBrowserEvent): void {
    const view = event.map.getView();
    const [width = 0, height = 0] = event.map.getSize() ?? [];
    const [x = 0, y = 0] = view.getCenter() ?? [];
    const angle = this.#kinetic.getAngle();
    const distance = this.#kinetic.getDistance();
    const [dx, dy] = this.#camera.shift(
      [width / 2, height / 2],
      [width / 2 + distance * Math.cos(angle), height / 2 + distance * Math.sin(angle)],
    );
    view.animate({
      center: [x + dx, y + dy],
      duration: flingDuration(distance, MIN_VELOCITY - DECAY * distance),
      easing: easeOut,
    });
  }
}
