import type { InteriorFloor } from "../../src/data/schema.ts";
import {
  type MappedFloor,
  type PlanePoint,
  isMapped,
  pointInPolygon,
  worldToFloor,
} from "../../src/interiors/model.ts";
import { pictureCorners } from "../../src/interiors/plans.ts";

/** Decoded floor picture: unpremultiplied R, G, B, A, row by row, or with `alphaOnly` the A alone. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8Array;
  readonly alphaOnly?: true;
}

/** `picture`'s alpha alone, a quarter of its bytes: the floor locator reads nothing else. */
export function alphaOf(picture: Picture): Picture {
  if (picture.alphaOnly === true) return picture;
  const alpha = new Uint8Array(picture.width * picture.height);
  for (let at = 0; at < alpha.length; at += 1) alpha[at] = picture.rgba[at * 4 + 3] ?? 0;
  return { width: picture.width, height: picture.height, rgba: alpha, alphaOnly: true };
}

export interface PlacedPicture {
  readonly floor: MappedFloor;
  readonly picture: Picture;
}

/** Alpha above which a picture pixel counts as drawn; the rest is the transparent margin. */
export const DRAWN_ALPHA = 16;
/** World grid, in metres, on which two pictures are compared. */
export const SAMPLE_METRES = 0.5;
/** Shares of the smaller piece's drawn area, and mean channel differences out of 255. */
export const STACK_OVERLAP = 0.4;
export const STACK_DIFFERENCE = 25;
/** A building's storeys: an attic may cover only a third of the floor below. */
export const BUILDING_OVERLAP = 0.2;
/** A cave-kind building: storeys that cover each other almost wholly, one above the other. */
export const STOREY_OVERLAP = 0.8;
export const STOREY_DIFFERENCE = 12;
/** How far, in metres, two storeys' height ranges may overlap. */
export const Z_TOUCH_METRES = 1;
/** How far, in metres, a pin may be from a drawn pixel of its floor's picture. */
export const PIN_REACH_METRES = 1;
/**
 * How far, in metres, an object standing on a floor may sit below the floor's
 * bottom: the knee of the gaps measured in the real data (docs/data-sources.md).
 */
export const FLOOR_TOLERANCE_METRES = 0.12;

/** How far, in metres, `z` lies outside `floor`'s height range; 0 inside it. */
export const heightOff = (floor: Pick<InteriorFloor, "minZ" | "maxZ">, z: number): number =>
  Math.max(floor.minZ - z, z - floor.maxZ, 0);

/** Whether `z` is in `floor`'s height range, or at most `FLOOR_TOLERANCE_METRES` below it. */
export const standsIn = (floor: Pick<InteriorFloor, "minZ" | "maxZ">, z: number): boolean =>
  floor.minZ - FLOOR_TOLERANCE_METRES <= z && z <= floor.maxZ;

/**
 * The offset of `placed`'s pixel at world `point` in its bytes, or undefined outside the picture
 * or on a transparent pixel.
 */
function drawnAt(placed: PlacedPicture, point: PlanePoint): number | undefined {
  const { u, v } = worldToFloor(placed.floor, point);
  const { width, height, rgba, alphaOnly } = placed.picture;
  const x = Math.floor(u);
  const y = Math.floor(v);
  if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
  const at = (y * width + x) * (alphaOnly === true ? 1 : 4);
  return (rgba[alphaOnly === true ? at : at + 3] ?? 0) > DRAWN_ALPHA ? at : undefined;
}

interface Box {
  readonly minX: number;
  readonly minY: number;
  readonly maxX: number;
  readonly maxY: number;
}

function boxOf(floor: MappedFloor): Box {
  const corners = pictureCorners(floor);
  return {
    minX: Math.min(...corners.map(({ x }) => x)),
    minY: Math.min(...corners.map(({ y }) => y)),
    maxX: Math.max(...corners.map(({ x }) => x)),
    maxY: Math.max(...corners.map(({ y }) => y)),
  };
}

/** Calls `visit` for each point of the `SAMPLE_METRES` world grid inside `box`, on cell centres. */
function sample(box: Box, visit: (point: PlanePoint) => void): void {
  const startX = (Math.floor(box.minX / SAMPLE_METRES) + 0.5) * SAMPLE_METRES;
  const startY = (Math.floor(box.minY / SAMPLE_METRES) + 0.5) * SAMPLE_METRES;
  for (let x = startX; x <= box.maxX; x += SAMPLE_METRES) {
    for (let y = startY; y <= box.maxY; y += SAMPLE_METRES) {
      visit({ x, y });
    }
  }
}

const drawnArea = new WeakMap<PlacedPicture, number>();

/** The number of grid points on a drawn pixel of `placed`. */
function drawnCount(placed: PlacedPicture): number {
  const known = drawnArea.get(placed);
  if (known !== undefined) return known;
  let count = 0;
  sample(boxOf(placed.floor), (point) => {
    if (drawnAt(placed, point) !== undefined) count += 1;
  });
  drawnArea.set(placed, count);
  return count;
}

export interface StackMeasure {
  /** The share of the smaller piece's drawn area that the other piece also draws. */
  readonly overlap: number;
  /** The mean difference of R, G and B where both draw, out of 255; 0 without overlap. */
  readonly difference: number;
}

/** How much two pieces draw on the same spot, and how different they look there. */
export function measureStack(a: PlacedPicture, b: PlacedPicture): StackMeasure {
  const boxA = boxOf(a.floor);
  const boxB = boxOf(b.floor);
  const shared = {
    minX: Math.max(boxA.minX, boxB.minX),
    minY: Math.max(boxA.minY, boxB.minY),
    maxX: Math.min(boxA.maxX, boxB.maxX),
    maxY: Math.min(boxA.maxY, boxB.maxY),
  };
  if (shared.minX >= shared.maxX || shared.minY >= shared.maxY) {
    return { overlap: 0, difference: 0 };
  }
  let both = 0;
  let difference = 0;
  sample(shared, (point) => {
    const atA = drawnAt(a, point);
    const atB = drawnAt(b, point);
    if (atA === undefined || atB === undefined) return;
    both += 1;
    for (let channel = 0; channel < 3; channel += 1) {
      difference += Math.abs(
        (a.picture.rgba[atA + channel] ?? 0) - (b.picture.rgba[atB + channel] ?? 0),
      );
    }
  });
  const smaller = Math.min(drawnCount(a), drawnCount(b));
  return {
    overlap: smaller === 0 ? 0 : both / smaller,
    difference: both === 0 ? 0 : difference / (both * 3),
  };
}

/**
 * Whether `upper` is a storey above `lower`: both draw over much of the same
 * ground, and then, in a building, one height range ends where the other
 * starts; in a cave, whose pieces repeat a stretch of their neighbour's border
 * at overlapping heights, the two must also look different there.
 */
export function isStacked(
  measure: StackMeasure,
  lower: MappedFloor,
  upper: MappedFloor,
  building: boolean,
): boolean {
  const apart =
    Math.min(lower.maxZ, upper.maxZ) - Math.max(lower.minZ, upper.minZ) <= Z_TOUCH_METRES;
  if (building) return apart && measure.overlap >= BUILDING_OVERLAP;
  if (measure.overlap < STACK_OVERLAP) return false;
  return (
    measure.difference >= STACK_DIFFERENCE ||
    (apart && measure.overlap >= STOREY_OVERLAP && measure.difference >= STOREY_DIFFERENCE)
  );
}

const byHeight = (a: PlacedPicture, b: PlacedPicture): number =>
  a.floor.minZ - b.floor.minZ ||
  a.floor.maxZ - b.floor.maxZ ||
  (a.floor.id < b.floor.id ? -1 : a.floor.id > b.floor.id ? 1 : 0);

/**
 * The level of each piece, by floor ID: the length of the longest chain of
 * stacked pieces below it, lowest first by `minZ`. The levels run from 0
 * without a gap.
 */
export function levelsByPicture(
  pieces: ReadonlyArray<PlacedPicture>,
  building: boolean,
  stacked: (lower: PlacedPicture, upper: PlacedPicture) => boolean = (lower, upper) =>
    isStacked(measureStack(lower, upper), lower.floor, upper.floor, building),
): ReadonlyMap<string, number> {
  const sorted = pieces.toSorted(byHeight);
  const levels = new Map<string, number>();
  sorted.forEach((upper, at) => {
    let level = 0;
    for (const lower of sorted.slice(0, at)) {
      const below = levels.get(lower.floor.id) ?? 0;
      if (below + 1 > level && stacked(lower, upper)) level = below + 1;
    }
    levels.set(upper.floor.id, level);
  });
  return levels;
}

/** Whether `point` lies within `PIN_REACH_METRES` of a drawn pixel of `placed`. */
export function onPicture(placed: PlacedPicture, point: PlanePoint): boolean {
  const steps = Math.ceil(PIN_REACH_METRES / SAMPLE_METRES);
  for (let i = -steps; i <= steps; i += 1) {
    for (let j = -steps; j <= steps; j += 1) {
      const dx = i * SAMPLE_METRES;
      const dy = j * SAMPLE_METRES;
      if (Math.hypot(dx, dy) > PIN_REACH_METRES) continue;
      if (drawnAt(placed, { x: point.x + dx, y: point.y + dy }) !== undefined) return true;
    }
  }
  return false;
}

/**
 * The floor at `position`, one rule for indoor pins, quest locations, herbs and
 * containers alike: inside the floor's footprint, in its height range by
 * `standsIn` and, for a floor whose picture `pictureOf` gives, on that picture.
 * The floor nearest in height wins, then the narrowest height range.
 */
export function locateOnPicture(
  floors: ReadonlyArray<InteriorFloor>,
  pictureOf: (floor: MappedFloor) => PlacedPicture | undefined,
  position: PlanePoint & { readonly z: number },
): InteriorFloor | undefined {
  return floors
    .filter((floor) => {
      if (!standsIn(floor, position.z)) return false;
      if (!pointInPolygon(floor.footprint, position)) return false;
      const placed = isMapped(floor) ? pictureOf(floor) : undefined;
      return placed === undefined || onPicture(placed, position);
    })
    .toSorted(
      (a, b) =>
        heightOff(a, position.z) - heightOff(b, position.z) ||
        a.maxZ - a.minZ - (b.maxZ - b.minZ) ||
        (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    )
    .at(0);
}

export interface BakedLevel extends Picture {
  /** World position of the picture's centre. */
  readonly centre: PlanePoint;
}

// The second pass keeps a pixel in proportion to its brightness, so the black outline where one
// piece ends is painted over by its neighbour's floor (docs/ui.md, 6.17).
const fillAlpha = (r: number, g: number, b: number): number =>
  Math.min(1, Math.max(0, (5 * (r + g + b)) / 255 - 1));

/**
 * One seamless picture of the pieces of a level, which must share a yaw of 0
 * and one scale: each piece drawn at its whole pixel nearest its place,
 * lowest first, then each piece's fill once more without its dark outline.
 * Undefined for fewer than two pieces or pieces that are turned.
 */
export function bakeLevel(pieces: ReadonlyArray<PlacedPicture>): BakedLevel | undefined {
  const first = pieces[0];
  if (pieces.length < 2 || first === undefined) return undefined;
  const mpp = first.floor.metresPerPixel;
  if (pieces.some(({ floor }) => floor.yaw !== 0 || floor.metresPerPixel !== mpp)) {
    return undefined;
  }
  const placed = pieces.toSorted(byHeight).map((piece) => ({
    piece,
    left: Math.round(piece.floor.centre.x / mpp - piece.picture.width / 2),
    top: Math.round((0 - piece.floor.centre.y) / mpp - piece.picture.height / 2),
  }));
  const minLeft = Math.min(...placed.map(({ left }) => left));
  const minTop = Math.min(...placed.map(({ top }) => top));
  const width = Math.max(...placed.map(({ left, piece }) => left + piece.picture.width)) - minLeft;
  const height = Math.max(...placed.map(({ top, piece }) => top + piece.picture.height)) - minTop;
  const out = new Uint8Array(width * height * 4);
  const draw = (fillOnly: boolean) => {
    for (const { piece, left, top } of placed) {
      const { width: w, height: h, rgba } = piece.picture;
      for (let y = 0; y < h; y += 1) {
        for (let x = 0; x < w; x += 1) {
          const from = (y * w + x) * 4;
          const r = rgba[from] ?? 0;
          const g = rgba[from + 1] ?? 0;
          const b = rgba[from + 2] ?? 0;
          let alpha = (rgba[from + 3] ?? 0) / 255;
          if (fillOnly) alpha *= fillAlpha(r, g, b);
          if (alpha === 0) continue;
          const to = ((top - minTop + y) * width + (left - minLeft + x)) * 4;
          const below = (out[to + 3] ?? 0) / 255;
          const total = alpha + below * (1 - alpha);
          const mix = (source: number, target: number) =>
            Math.round((source * alpha + target * below * (1 - alpha)) / total);
          out[to] = mix(r, out[to] ?? 0);
          out[to + 1] = mix(g, out[to + 1] ?? 0);
          out[to + 2] = mix(b, out[to + 2] ?? 0);
          out[to + 3] = Math.round(total * 255);
        }
      }
    }
  };
  draw(false);
  draw(true);
  return {
    width,
    height,
    rgba: out,
    centre: { x: (minLeft + width / 2) * mpp, y: (0 - (minTop + height / 2)) * mpp },
  };
}
