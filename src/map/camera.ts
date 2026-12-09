import type View from "ol/View";

/** The view's centre in world metres and its resolution in metres per pixel, as the URL holds them. */
export interface Camera {
  readonly x: number;
  readonly y: number;
  readonly res: number;
}

// Adding 0 turns -0 into 0, so a centre just west or south of 0 reads as 0.
const toDecimetre = (metres: number): number => Math.round(metres * 10) / 10 + 0;

const toThreeDigits = (value: number): number => Number(value.toPrecision(3));

/**
 * The view's camera with the centre rounded to 0.1 m and the resolution to 3
 * significant digits. A view without a centre or a resolution reads as 0.
 */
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

/**
 * Moves the view to `camera`, unless the view already reads as `camera`: the
 * URL echoes every move with rounded values, which must not snap the view.
 */
export function applyCamera(view: View, camera: Camera): void {
  if (sameCamera(readCamera(view), camera)) return;
  view.setCenter([camera.x, camera.y]);
  view.setResolution(camera.res);
}
