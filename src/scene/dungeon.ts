import { pictureCorners, type Plan } from "../interiors/plans.ts";
import type { PatchMesh } from "./terrain.ts";
import type OlMap from "ol/Map";
import { coveredPadding } from "../interiors/go-inside.ts";
import { MOVE_DURATION_MS, prefersReducedMotion } from "../map/motion.ts";
import { type Frame, eyeOf, frameOf, LENS, project, resolutionAt, unproject } from "./camera.ts";
import { roundView, type SceneView } from "./view.ts";
import { CAVE_MAX_RESOLUTION } from "../interiors/overlay.ts";
import { roomInBuilding, rooms } from "./underground.ts";
import { rockCut } from "./cut.ts";
import { hasFloorGeometryOnly } from "../interiors/scene-geometry.ts";
import { pointInPolygon } from "../interiors/model.ts";
import type { Pack } from "./pack.ts";

interface PassageMesh extends PatchMesh {
  readonly edge: (x: number, y: number) => number;
  readonly elevation?: number;
  readonly lining?: PatchMesh;
  readonly bounds: readonly [number, number, number, number];
  readonly contains: (x: number, y: number) => boolean;
}

export interface Dungeon {
  readonly plan: Plan;
  readonly level: number;
  readonly mesh: PassageMesh;
}

type Surface = (x: number, y: number) => number;
type Door = Plan["entrances"][number]["position"];

function clearApproach(frame: Frame, door: Door, surface: Surface): boolean {
  const [x, y, z] = eyeOf(frame);
  const dx = door.x - x,
    dy = door.y - y;
  const length = Math.hypot(dx, dy);
  // Ignore the last few metres where the terrain spans the mouth of the cave.
  for (let d = 2; d < length - 4; d += Math.max(2, length / 96)) {
    const t = d / length;
    if (surface(x + dx * t, y + dy * t) > z + (door.z - z) * t + 1) return false;
  }
  return true;
}

export function fitFloor(
  map: OlMap,
  floor: Dungeon,
  view: SceneView,
  surface: Surface,
  entrance: string | undefined,
  fit: boolean,
): SceneView | undefined {
  const { mesh, plan, level } = floor;
  const [width = 0, height = 0] = map.getSize() ?? [];
  const [w, s, e, n] = mesh.bounds;
  if (!width || !height || w > e) return;
  const [top, right, bottom, left] = coveredPadding(map, width, height);
  const room = Math.max(1, Math.min(width - left - right, height - top - bottom));
  const camera = map.getView();
  const [x = 0, y = 0] = camera.getCenter() ?? [];
  const size = [width, height] as const;
  const current = frameOf(
    { x, y, resolution: camera.getResolution() ?? 1 },
    view,
    size,
    surface,
    mesh.elevation,
  );
  const doors = plan.entrances.filter((entry) => entry.level === level);
  const door = (
    doors.find((entry) => entry.featureId === entrance) ??
    doors.find((entry) =>
      plan.interiors.some((interior) =>
        interior.entrances.some((link) => link.featureId === entry.featureId),
      ),
    ) ??
    doors[0]
  )?.position;
  const clear = (frame: Frame) => {
    if (!door) return true;
    const hit = project(frame, door.x, door.y, mesh.elevation === undefined ? frame.z : door.z);
    return (
      hit &&
      hit.x >= left &&
      hit.x <= width - right &&
      hit.y >= top &&
      hit.y <= height - bottom &&
      clearApproach(frame, door, surface)
    );
  };
  const hidden = !clear(current);
  if (!fit && !hidden && floorInView(current, mesh.bounds, current.z)) return;
  const resolution = Math.min(
    CAVE_MAX_RESOLUTION,
    // Keep the eye clear of the roofs above small stair landings.
    Math.max(
      camera.getMinResolution(),
      resolutionAt(38, height),
      ((Math.hypot(e - w, n - s) + 6) * 1.16) / room,
    ),
  );
  const target = (angle: SceneView) => {
    const frame = frameOf({ x: 0, y: 0, resolution }, angle, size, () => 0);
    const [dx, dy] = unproject(frame, (width + left - right) / 2, (height + top - bottom) / 2) ?? [
      0, 0,
    ];
    const position = { x: (w + e) / 2 - dx, y: (s + n) / 2 - dy, resolution };
    if (door && !clear(frameOf(position, angle, size, surface, mesh.elevation))) {
      position.x = door.x - dx;
      position.y = door.y - dy;
    }
    return position;
  };
  let aim = target(view);
  let turn: SceneView | undefined;
  // Keep the heading unless a ridge blocks the entrance even when centred.
  if (door && !clear(frameOf(aim, view, size, surface, mesh.elevation))) {
    for (const offset of [30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180]) {
      const next = roundView({ turn: view.turn + offset, tilt: view.tilt });
      const at = target(next);
      if (!clear(frameOf(at, next, size, surface, mesh.elevation))) continue;
      aim = at;
      turn = next;
      break;
    }
  }
  camera.cancelAnimations();
  const center = [aim.x, aim.y];
  if (prefersReducedMotion()) {
    camera.setCenter(center);
    camera.setResolution(resolution);
  } else camera.animate({ center, resolution, duration: MOVE_DURATION_MS });
  return turn;
}

// Fewer pixels than this are a speck, not a floor.
const LEAST_PIXELS = 24;
// The floor can lie lower than the ground at the centre, which sets the view's own scale.
const DEPTH_SLACK = 1.25;

// Whether the camera shows enough of a floor to cut the land open and hide the other pins.
export function floorInView(
  frame: Frame,
  [w, s, e, n]: PassageMesh["bounds"],
  floorZ: number,
): boolean {
  if (w > e || resolutionAt(frame.distance, frame.height) > CAVE_MAX_RESOLUTION + 1e-6)
    return false;
  const { right, up, forward } = frame;
  const dz = floorZ - frame.z;
  const corners = [
    [w, s],
    [e, s],
    [e, n],
    [w, n],
  ].map(([x = 0, y = 0]) => {
    const dx = x - frame.x;
    const dy = y - frame.y;
    const depth = frame.distance + dx * forward[0] + dy * forward[1] + dz * forward[2];
    return {
      depth,
      across: dx * right[0] + dy * right[1],
      above: dx * up[0] + dy * up[1] + dz * up[2],
      tall: depth / LENS,
      wide: (depth / LENS) * (frame.width / frame.height),
    };
  });
  // A floor larger than the screen has no corner on it, so test the sides of the view instead.
  if (
    corners.every(({ depth }) => depth <= 1) ||
    corners.every(({ across, wide }) => across < -wide) ||
    corners.every(({ across, wide }) => across > wide) ||
    corners.every(({ above, tall }) => above < -tall) ||
    corners.every(({ above, tall }) => above > tall)
  )
    return false;
  const nearest = Math.max(1, Math.min(...corners.map(({ depth }) => depth)));
  const resolution = resolutionAt(nearest, frame.height);
  return (
    resolution <= CAVE_MAX_RESOLUTION * DEPTH_SLACK &&
    Math.hypot(e - w, n - s) >= LEAST_PIXELS * resolution
  );
}

// The same level can span several rotated trigger pictures. Join them before finding the walls.
export async function dungeon(
  plan: Plan,
  level: number,
  baseUrl: string,
  signal: AbortSignal,
  library?: Promise<Pack | undefined>,
  surface?: (x: number, y: number) => number,
): Promise<Dungeon> {
  const joined = plan.images[level];
  const floors = plan.levels[level]!;
  const pieces = joined ? [{ ...joined, yaw: 0 }] : floors;
  const corners = floors.flatMap(pictureCorners);
  const west = Math.min(...corners.map((p) => p.x)) - 6;
  const north = Math.max(...corners.map((p) => p.y)) + 6;
  const spanX = Math.max(...corners.map((p) => p.x)) - west + 6;
  const spanY = north - Math.min(...corners.map((p) => p.y)) + 6;
  const step = Math.max(0.16, spanX / 860, spanY / 860);
  const width = Math.ceil(spanX / step),
    height = Math.ceil(spanY / step);
  const sheet = document.createElement("canvas");
  sheet.width = width;
  sheet.height = height;
  const ctx = sheet.getContext("2d");
  if (!ctx) throw Error("No floor canvas");
  const images = await Promise.all(
    pieces.map(async (piece) => {
      if (hasFloorGeometryOnly(piece)) return undefined;
      const img = new Image();
      img.src = baseUrl + piece.image.path;
      await img.decode();
      return img;
    }),
  );
  signal.throwIfAborted();
  for (const [i, piece] of pieces.entries()) {
    const image = images[i];
    if (!image) {
      ctx.beginPath();
      for (const p of floors[i]!.footprint) ctx.lineTo((p.x - west) / step, (north - p.y) / step);
      ctx.closePath();
      ctx.fill();
      continue;
    }
    const w = (piece.image.width * piece.metresPerPixel) / step,
      h = (piece.image.height * piece.metresPerPixel) / step;
    ctx.save();
    ctx.translate((piece.centre.x - west) / step, (north - piece.centre.y) / step);
    ctx.rotate((-piece.yaw * Math.PI) / 180);
    ctx.drawImage(image, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
  const data = ctx.getImageData(0, 0, width, height).data;
  const mask = Uint8Array.from({ length: width * height }, (_, i) =>
    data[4 * i + 3]! >= 96 ? 1 : 0,
  );
  const pack = await library;
  signal.throwIfAborted();
  const mesh = passages(mask, width, height, west, north, step, data);
  const actual = pack && rooms(pack, plan, level, mesh.edge);
  if (!actual) {
    if (floors.some(hasFloorGeometryOnly))
      return { plan, level, mesh: { ...mesh, bounds: [Infinity, Infinity, -Infinity, -Infinity] } };
    return { plan, level, mesh };
  }
  const house = roomInBuilding(plan);
  let lining: PatchMesh | undefined;
  if (house && !floors.some(hasFloorGeometryOnly)) {
    const z = Math.min(...floors.map((f) => f.minZ)) + 0.3 - actual.elevation;
    for (let i = 0; i < mesh.points.length; i += 4) {
      mesh.points[i + 2] = z;
      const at = { x: mesh.points[i]!, y: mesh.points[i + 1]! };
      if (!floors.some((f) => pointInPolygon(f.footprint, at))) mesh.points[i + 3] = 1;
    }
    lining = mesh;
  } else if (!house && surface) {
    lining = rockCut(actual, mesh.bounds, surface);
  }
  return { plan, level, mesh: { ...mesh, ...actual, ...(lining && { lining }) } };
}

// Two chamfer sweeps give distance to the nearest wall on both sides of the passage.
export function passages(
  mask: Uint8Array,
  width: number,
  height: number,
  west: number,
  north: number,
  step: number,
  colours?: Uint8ClampedArray,
): PassageMesh {
  const count = width * height;
  const distance = new Float32Array(count).fill(100);
  for (const dir of [1, -1]) {
    for (let j = 1; j < height - 1; j++)
      for (let i = 1; i < width - 1; i++) {
        const a = dir === 1 ? j * width + i : count - 1 - j * width - i;
        const above = a - dir * width;
        distance[a] = Math.min(
          distance[a]!,
          mask[a] !== mask[a - dir] || mask[a] !== mask[above] ? 0.5 : 100,
          distance[a - dir]! + 1,
          distance[above]! + 1,
          distance[above - 1]! + 1.414,
          distance[above + 1]! + 1.414,
        );
      }
  }
  const offsets = new Int32Array(count).fill(-1);
  let used = 0;
  for (let i = 0; i < count; i++) if (mask[i] || distance[i]! <= 1.5) offsets[i] = used++;
  const points = new Float32Array(used * 4),
    normals = new Int8Array(used * 4);
  const indices = new Uint32Array(used * 6);
  let lowX = Infinity,
    lowY = Infinity,
    highX = -Infinity,
    highY = -Infinity;
  let n = 0;
  for (let j = 0; j < height - 1; j++)
    for (let i = 0; i < width - 1; i++) {
      const k = i + j * width,
        a = offsets[k]!;
      if (a < 0) continue;
      const x = west + (i + 0.5) * step,
        y = north - (j + 0.5) * step;
      const d = (mask[k] ? -1 : 1) * distance[k]! * step;
      if (mask[k]) {
        lowX = Math.min(lowX, x);
        highX = Math.max(highX, x);
        lowY = Math.min(lowY, y);
        highY = Math.max(highY, y);
      }
      points[4 * a] = x;
      points[4 * a + 1] = y;
      points[4 * a + 3] = d;
      for (let channel = 0; channel < 3; channel++)
        normals[4 * a + channel] = (colours?.[4 * k + channel] ?? 0) >> 1;
      const b = offsets[k + 1]!,
        c = offsets[k + width]!,
        e = offsets[k + width + 1]!;
      if (b < 0 || c < 0 || e < 0) continue;
      indices[n++] = a;
      indices[n++] = c;
      indices[n++] = b;
      indices[n++] = b;
      indices[n++] = c;
      indices[n++] = e;
    }
  return {
    points,
    normals,
    indices: indices.subarray(0, n),
    bounds: [lowX, lowY, highX, highY],
    edge(x, y) {
      const i = Math.floor((x - west) / step),
        j = Math.floor((north - y) / step);
      if (i < 0 || i >= width || j < 0 || j >= height) return 100;
      const at = i + j * width;
      return distance[at]! * step * (mask[at] ? -1 : 1);
    },
    contains(x, y) {
      const i = Math.floor((x - west) / step),
        j = Math.floor((north - y) / step);
      if (i < 0 || i >= width || j < 0 || j >= height) return false;
      const at = i + j * width;
      return Boolean(mask[at]) || distance[at]! * step < 1.25;
    },
  };
}
