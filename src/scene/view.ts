// Apart from the camera's geometry, because every page's URL code loads this.
export interface SceneView {
  // Degrees clockwise from north, and degrees from straight down.
  readonly turn: number;
  readonly tilt: number;
}

export const MAX_TILT = 71;
export const DEFAULT_VIEW: SceneView = { turn: 0, tilt: 50 };

export const clamp = (value: number, low: number, high: number): number =>
  Math.max(low, Math.min(high, value));

export const turned = (turn: number): number => ((turn % 360) + 360) % 360;
export const clampView = ({ turn, tilt }: SceneView): SceneView => ({
  turn: turned(turn),
  tilt: clamp(tilt, 0, MAX_TILT),
});
// To a tenth of a degree, as the URL keeps it.
export const roundView = (view: SceneView): SceneView => {
  const { turn, tilt } = clampView(view);
  return { turn: (Math.round(turn * 10) / 10) % 360, tilt: Math.round(tilt * 10) / 10 };
};
export const sameView = (one: SceneView, other: SceneView): boolean =>
  one.turn === other.turn && one.tilt === other.tilt;
