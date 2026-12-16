import EventType from "ol/events/EventType";
import Interaction from "ol/interaction/Interaction";
import type MapBrowserEvent from "ol/MapBrowserEvent";
import type OlMap from "ol/Map";
import { clamp } from "ol/math";
import type { Pixel } from "ol/pixel";
import type View from "ol/View";
import { onZoomEnd, prefersReducedMotion, ZOOM_DURATION_MS } from "./motion.ts";

// Match OpenLayers' MouseWheelZoom delta normalisation so one notch covers the same zoom distance.
const DELTA_LINE_MULTIPLIER = 40;
const DELTA_PAGE_MULTIPLIER = 300;
const DELTA_PINCH_MULTIPLIER = 3;
const DELTA_PER_ZOOM = 300;
const MAX_DELTA = 2;
const TRACKPAD_THRESHOLD = 4;
const TRACKPAD_GAP_MS = 400;
export const TRACKPAD_IDLE_MS = 80;
// easeOut's slope at its start; a steeper start would overshoot the target (docs/ui.md section 8).
const MAX_SLOPE = 3;

// A cubic from slope `slope` at its start to rest at its end; slope 3 is OpenLayers' easeOut.
export const easeFrom =
  (slope: number) =>
  (t: number): number =>
    slope * t * (1 - t) ** 2 + t * t * (3 - 2 * t);

const slopeAt = (slope: number, t: number): number => (1 - t) * (slope * (1 - 3 * t) + 6 * t);

// How far a negative slope's ease turns back past its start, as a share of its distance (≤ 0).
const dip = (slope: number): number => (slope >= 0 ? 0 : easeFrom(slope)(slope / (3 * slope - 6)));

// The wheel zoom under way, in resolution, which OpenLayers' animation moves in a straight line.
interface Flight {
  readonly zoom: number;
  readonly from: number;
  readonly to: number;
  readonly start: number;
  readonly duration: number;
  readonly slope: number;
}

// Replaces OpenLayers' MouseWheelZoom, whose 80 ms debounce stalls the first frame of every wheel
// notch and whose cancelAnimations drops the remaining delta during rapid scrolling (docs/ui.md §8).
export class WheelZoom extends Interaction {
  private mode: "trackpad" | "wheel" | "pinch" | undefined;
  private lastEventTime = 0;
  private trackpadTimer: ReturnType<typeof setTimeout> | undefined;
  private lastDelta = 0;
  private lastPixel: Pixel = [0, 0];
  private flight: Flight | undefined;

  override setMap(map: OlMap | null): void {
    if (map === null) this.clearTrackpad();
    super.setMap(map);
  }

  // A pending timer means this interaction holds one `beginInteraction`: end it, or the view stays
  // interacting for good and never sends `moveend`.
  private clearTrackpad(): void {
    if (this.trackpadTimer !== undefined) {
      clearTimeout(this.trackpadTimer);
      this.trackpadTimer = undefined;
      this.getMap()?.getView().endInteraction();
    }
    this.mode = undefined;
    this.flight = undefined;
  }

  // One interaction until no wheel event has come for TRACKPAD_IDLE_MS: `moveend` waits for it.
  private holdInteraction(view: View): void {
    if (this.trackpadTimer !== undefined) {
      clearTimeout(this.trackpadTimer);
    } else {
      if (view.getAnimating()) view.cancelAnimations();
      view.beginInteraction();
    }
    this.trackpadTimer = setTimeout(() => {
      this.trackpadTimer = undefined;
      this.mode = undefined;
      const currentMap = this.getMap();
      if (currentMap === null) return;
      // As MouseWheelZoom ends it: a constrained view settles toward the last notch, about the pointer.
      const settling = currentMap.getView();
      settling.endInteraction(
        settling.getConstrainResolution() ? 100 : undefined,
        Math.sign(this.lastDelta),
        currentMap.getCoordinateFromPixel(this.lastPixel),
      );
    }, TRACKPAD_IDLE_MS);
  }

  override handleEvent(mapBrowserEvent: MapBrowserEvent): boolean {
    if (mapBrowserEvent.type !== EventType.WHEEL) return true;
    const original = mapBrowserEvent.originalEvent;
    if (!(original instanceof WheelEvent)) return true;
    original.preventDefault();

    let delta = original.deltaY;
    if (original.deltaMode === WheelEvent.DOM_DELTA_LINE) delta *= DELTA_LINE_MULTIPLIER;
    else if (original.deltaMode === WheelEvent.DOM_DELTA_PAGE) delta *= DELTA_PAGE_MULTIPLIER;
    if (delta === 0) return false;

    const map = mapBrowserEvent.map;
    const view = map.getView();
    const anchor = map.getCoordinateFromPixel(mapBrowserEvent.pixel);
    this.lastDelta = delta;
    this.lastPixel = mapBrowserEvent.pixel;
    const isPinch = original.ctrlKey;
    const now = Date.now();
    if (!isPinch && this.mode === "pinch") this.clearTrackpad();
    if (isPinch) this.mode = "pinch";
    else if (this.mode === undefined || now - this.lastEventTime > TRACKPAD_GAP_MS) {
      this.mode = Math.abs(delta) < TRACKPAD_THRESHOLD ? "trackpad" : "wheel";
    }
    this.lastEventTime = now;

    if (this.mode !== "wheel") {
      this.holdInteraction(view);
      const scaled = isPinch ? delta * DELTA_PINCH_MULTIPLIER : delta;
      view.adjustZoom(-scaled / DELTA_PER_ZOOM, anchor);
      return false;
    }

    const base = this.flight?.zoom ?? view.getZoom();
    if (base === undefined) return false;
    const step = clamp(-delta / DELTA_PER_ZOOM, -MAX_DELTA, MAX_DELTA);
    const targetZoom = view.getConstrainedZoom(base + step);
    if (targetZoom === undefined) return false;
    const targetResolution = view.getResolutionForZoom(targetZoom);
    if (targetResolution === undefined) return false;

    const from = view.getResolution();
    const speed = this.speed(now);
    if (view.getAnimating()) view.cancelAnimations();
    if (prefersReducedMotion()) {
      // Instant steps in a burst are one gesture, so the URL, React and the names update once at
      // its end rather than at every notch.
      this.holdInteraction(view);
      const currentResolution = view.getResolution();
      if (currentResolution !== undefined) {
        view.adjustResolution(targetResolution / currentResolution, anchor);
      } else {
        view.setResolution(targetResolution);
      }
      return false;
    }

    // A tick mid-zoom carries on at the zoom's speed: the next ease starts at that slope, and
    // shorter where the target is too near to reach at it without overshooting. A reversal's
    // negative slope turns back past the start by its momentum, about 0.15 × speed × duration,
    // held within the view's resolutions, which OpenLayers does not hold an animation to.
    const distance = from === undefined ? 0 : targetResolution - from;
    const reach = distance === 0 ? 0 : (speed * ZOOM_DURATION_MS) / distance;
    let slope = speed === 0 ? MAX_SLOPE : Math.min(reach, MAX_SLOPE);
    if (slope < 0 && from !== undefined) {
      const limit = distance > 0 ? view.getMinResolution() : view.getMaxResolution();
      const room = (limit - from) / distance;
      if (dip(slope) < room) {
        let low = slope;
        let high = 0;
        for (let step = 0; step < 32; step++) {
          const middle = (low + high) / 2;
          if (dip(middle) < room) low = middle;
          else high = middle;
        }
        slope = high;
      }
    }
    const flight: Flight = {
      zoom: targetZoom,
      from: from ?? targetResolution,
      to: targetResolution,
      start: Date.now(),
      duration: reach > MAX_SLOPE ? (MAX_SLOPE * distance) / speed : ZOOM_DURATION_MS,
      slope,
    };
    view.animate({
      resolution: targetResolution,
      anchor,
      duration: flight.duration,
      easing: easeFrom(flight.slope),
    });
    this.flight = flight;
    onZoomEnd(view, () => {
      if (this.flight === flight) this.flight = undefined;
    });
    return false;
  }

  // Resolution per ms of the wheel zoom under way, on OpenLayers' clock.
  private speed(now: number): number {
    const flight = this.flight;
    if (flight === undefined || flight.duration <= 0) return 0;
    const t = clamp((now - flight.start) / flight.duration, 0, 1);
    return ((flight.to - flight.from) / flight.duration) * slopeAt(flight.slope, t);
  }
}

// A panel floating over the map scrolls nothing, so the wheel, and with it a trackpad pinch, zooms
// the map under it instead of stopping at the panel.
export function passWheelToMap(element: HTMLElement, map: OlMap): () => void {
  const pass = (event: WheelEvent) => {
    event.preventDefault();
    map.getViewport()?.dispatchEvent(new WheelEvent(event.type, event));
  };
  element.addEventListener("wheel", pass, { passive: false });
  return () => element.removeEventListener("wheel", pass);
}
