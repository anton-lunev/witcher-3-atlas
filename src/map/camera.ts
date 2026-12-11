import type View from "ol/View";

// The place-name zoom in m per CSS px (docs/ui.md section 6.20).
export const PIN_ZOOM = 1;

export interface Camera {
  readonly x: number;
  readonly y: number;
  readonly res: number;
}

// Adding 0 turns -0 into 0, so a centre just west or south of 0 reads as 0.
const toDecimetre = (metres: number): number => Math.round(metres * 10) / 10 + 0;

const toThreeDigits = (value: number): number => Number(value.toPrecision(3));

// Centre to 0.1 m and resolution to 3 significant digits. A view without either reads as 0.
export function readCamera(view: View): Camera {
  const [x = 0, y = 0] = view.getCenter() ?? [];
  return {
    x: toDecimetre(x),
    y: toDecimetre(y),
    res: toThreeDigits(view.getResolution() ?? 0),
  };
}

export function sameCamera(a: Camera, b: Camera): boolean {
  return a.x === b.x && a.y === b.y && a.res === b.res;
}

// A view that already reads as `camera` stays put: the URL echo must not snap it. A camera from
// elsewhere (Back) stops a running move, whose last frame would otherwise win and be written back.
export function applyCamera(view: View, camera: Camera): void {
  if (sameCamera(readCamera(view), camera)) return;
  view.cancelAnimations();
  view.setCenter([camera.x, camera.y]);
  view.setResolution(camera.res);
}
