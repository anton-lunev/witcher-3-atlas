import { clamp, MAX_TILT, type SceneView } from "./view.ts";

// Keeps the 2D map's centre and scale: the ground at the centre is drawn at the view's own
// resolution (docs/3d-integration.md, Camera).
export const LENS = 1.95;

export type Vector = readonly [number, number, number];

export interface Frame {
  readonly x: number;
  readonly y: number;
  // The height the camera looks at.
  readonly z: number;
  readonly distance: number;
  readonly right: Vector;
  readonly up: Vector;
  readonly forward: Vector;
  readonly width: number;
  readonly height: number;
}

const MIN_ELEVATION = ((90 - MAX_TILT) * Math.PI) / 180;
const MAX_ELEVATION = 1.56;

export const distanceAt = (resolution: number, height: number): number =>
  (resolution * height * LENS) / 2;
export const resolutionAt = (distance: number, height: number): number =>
  (2 * distance) / (LENS * height);

export function elevationOf(tilt: number): number {
  return clamp(((90 - tilt) * Math.PI) / 180, MIN_ELEVATION, MAX_ELEVATION);
}

export function frameOf(
  target: { readonly x: number; readonly y: number; readonly resolution: number },
  view: SceneView,
  size: readonly [number, number],
  surface: (x: number, y: number) => number,
  // The height to look at, where the camera still eases to the ground's own.
  z = surface(target.x, target.y),
): Frame {
  const { x, y, resolution } = target;
  const [width, height] = size;
  const distance = distanceAt(resolution, height);
  const angle = (view.turn * Math.PI) / 180;
  const sin = Math.sin(angle);
  const cos = Math.cos(angle);
  let elevation = elevationOf(view.tilt);
  if (view.tilt > 55) {
    // A clear eye can still look straight into a ridge. Stop lifting when the orbit
    // would put the eye on the near side of that ridge.
    const ground = Math.max(z, surface(x, y));
    let slope = Math.tan(elevation);
    for (let i = 3; i < 20; i++) {
      const back = (distance * i) / 20;
      const rise = surface(x - sin * back, y - cos * back) - ground + 0.08 * back;
      if (rise > slope * back) {
        slope = Math.max(
          slope,
          Math.min(rise, Math.sqrt(distance * distance - back * back)) / back,
        );
      }
    }
    elevation += (Math.atan(slope) - elevation) * Math.min(1, (view.tilt - 55) / 15);
  }
  if (elevation < 1.52) {
    const clears = (angle: number) => {
      const back = distance * Math.cos(angle);
      return z + distance * Math.sin(angle) > surface(x - sin * back, y - cos * back) + 3;
    };
    // Find the first clear interval before refining it, so descending through a slope never
    // snaps the camera upward by a whole search step.
    let blocked = elevation;
    while (elevation < 1.52 && !clears(elevation)) {
      blocked = elevation;
      elevation = Math.min(1.52, elevation + 0.102);
    }
    if (elevation > blocked) {
      for (let i = 0; i < 7; i++) {
        const middle = (blocked + elevation) / 2;
        if (clears(middle)) elevation = middle;
        else blocked = middle;
      }
    }
  }
  const down = Math.sin(elevation);
  const level = Math.cos(elevation);
  return {
    x,
    y,
    z,
    distance,
    right: [cos, -sin, 0],
    up: [sin * down, cos * down, level],
    forward: [sin * level, cos * level, -down],
    width,
    height,
  };
}

export const eyeOf = ({ x, y, z, distance, forward }: Frame): Vector => [
  x - distance * forward[0],
  y - distance * forward[1],
  z - distance * forward[2],
];

// The CSS pixel of a point and its depth in metres, or undefined behind the eye.
export function project(
  frame: Frame,
  x: number,
  y: number,
  z: number,
): { readonly x: number; readonly y: number; readonly depth: number } | undefined {
  const { right, up, forward, width, height } = frame;
  const dx = x - frame.x;
  const dy = y - frame.y;
  const dz = z - frame.z;
  const depth = frame.distance + dx * forward[0] + dy * forward[1] + dz * forward[2];
  if (depth <= 1) return undefined;
  const scale = (height * LENS) / 2 / depth;
  return {
    x: width / 2 + scale * (dx * right[0] + dy * right[1]),
    y: height / 2 - scale * (dx * up[0] + dy * up[1] + dz * up[2]),
    depth,
  };
}

// During a descent the chosen floor is still below the centre of the orbit.
export function unproject(
  frame: Frame,
  px: number,
  py: number,
  planeZ = frame.z,
): readonly [number, number] | undefined {
  const { right, up, forward, width, height, distance } = frame;
  const scale = 2 / (LENS * height);
  const across = (px - width / 2) * scale;
  const above = (height / 2 - py) * scale;
  const [rayX, rayY, rayZ] = [0, 1, 2].map(
    (axis) => forward[axis]! + across * right[axis]! + above * up[axis]!,
  ) as [number, number, number];
  if (rayZ >= -0.05) return undefined;
  const reach = (distance * forward[2] + (planeZ - frame.z)) / rayZ;
  if (reach <= 0) return undefined;
  return [
    frame.x - distance * forward[0] + reach * rayX,
    frame.y - distance * forward[1] + reach * rayY,
  ];
}

// The depth of a sphere that touches the view, or undefined.
export function seen(
  frame: Frame,
  x: number,
  y: number,
  z: number,
  radius: number,
): number | undefined {
  const { right, up, forward, width, height, distance } = frame;
  const dx = x - frame.x;
  const dy = y - frame.y;
  const dz = z - frame.z;
  const depth = distance + dx * forward[0] + dy * forward[1] + dz * forward[2];
  const room = (depth + radius) / LENS;
  return depth < -radius ||
    Math.abs(dx * right[0] + dy * right[1]) > radius + (room * width) / height ||
    Math.abs(dx * up[0] + dy * up[1] + dz * up[2]) > radius + room
    ? undefined
    : depth;
}
