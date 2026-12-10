import type { Interior } from "../../src/data/schema.ts";
import {
  type MappedFloor,
  type PlanePoint,
  isMapped,
  pointInPolygon,
} from "../../src/interiors/model.ts";
import { MIN_GAIN, drawnSamples, overlapOf } from "./picture-fit.ts";
import type { Picture } from "./plan-levels.ts";

// The derivation of these numbers is in docs/data-sources.md, Interiors, Variant twins.
/** Overlap of two outlines from which they are one room. */
export const SAME_ROOM = 0.9;
/** Share of the shorter height range two floors must share to be one storey. */
const SAME_STOREY = 0.5;
/** Grid cells along the longer side of two outlines' bounds on which their overlap is sampled. */
const OUTLINE_SAMPLES = 60;

const VARIANT = /_\d+v_/;

/**
 * The picture name with its variant token (`_1v_`, `_2v_`) taken out, or `undefined` for a name
 * without one: `bob_house_rich_05_a_corner_1v_3f` and `…_2v_3f` draw one building's third floor
 * for two decorations of it.
 */
export function variantKey(name: string): string | undefined {
  const lower = name.toLowerCase();
  return VARIANT.test(lower) ? lower.replace(VARIANT, "_v_") : undefined;
}

function outlineOverlap(
  first: ReadonlyArray<PlanePoint>,
  second: ReadonlyArray<PlanePoint>,
): number {
  const xs = [...first, ...second].map(({ x }) => x);
  const ys = [...first, ...second].map(({ y }) => y);
  const minX = Math.min(...xs);
  const minY = Math.min(...ys);
  const step = Math.max(Math.max(...xs) - minX, Math.max(...ys) - minY) / OUTLINE_SAMPLES;
  if (step <= 0) return 0;
  let both = 0;
  let either = 0;
  for (let x = minX + step / 2; x < Math.max(...xs); x += step) {
    for (let y = minY + step / 2; y < Math.max(...ys); y += step) {
      const inFirst = pointInPolygon(first, { x, y });
      const inSecond = pointInPolygon(second, { x, y });
      if (inFirst && inSecond) both += 1;
      if (inFirst || inSecond) either += 1;
    }
  }
  return either === 0 ? 0 : both / either;
}

const oneStorey = (first: MappedFloor, second: MappedFloor): boolean =>
  Math.min(first.maxZ, second.maxZ) - Math.max(first.minZ, second.minZ) >=
  SAME_STOREY * Math.min(first.maxZ - first.minZ, second.maxZ - second.minZ);

/**
 * The floors to leave out because another decoration of the same building draws their room
 * better. Two component-kind floors of different interiors are one room in two variants when
 * their picture names differ only in the variant token, their outlines overlap by `SAME_ROOM`
 * and they share a storey. Of such a pair the floor whose picture covers its outline less, by
 * `MIN_GAIN` or more, is left out; otherwise both stay. `twinned` counts the floors in such pairs.
 */
export function variantTwins(
  interiors: ReadonlyArray<Interior>,
  pictureOf: (name: string) => Picture | undefined,
): { readonly twinned: number; readonly dropped: ReadonlyArray<string> } {
  const floors = interiors.flatMap((interior) =>
    interior.kind !== "component"
      ? []
      : interior.floors.filter(isMapped).flatMap((floor) => {
          const key = variantKey(floor.name);
          const picture = pictureOf(floor.name.toLowerCase());
          return key === undefined || picture === undefined
            ? []
            : [{ interior: interior.id, floor, key, picture }];
        }),
  );
  const cover = new Map<string, number>();
  const coverOf = ({ floor, picture }: (typeof floors)[number]): number => {
    const known = cover.get(floor.id);
    if (known !== undefined) return known;
    const value = overlapOf(drawnSamples(picture), floor, 0, floor.metresPerPixel);
    cover.set(floor.id, value);
    return value;
  };
  const dropped = new Set<string>();
  const twinned = new Set<string>();
  for (const [at, first] of floors.entries()) {
    for (const second of floors.slice(at + 1)) {
      if (first.interior === second.interior || first.key !== second.key) continue;
      if (first.floor.name.toLowerCase() === second.floor.name.toLowerCase()) continue;
      if (!oneStorey(first.floor, second.floor)) continue;
      if (outlineOverlap(first.floor.footprint, second.floor.footprint) < SAME_ROOM) continue;
      twinned.add(first.floor.id).add(second.floor.id);
      const lead = coverOf(first) - coverOf(second);
      if (lead >= MIN_GAIN) dropped.add(second.floor.id);
      if (-lead >= MIN_GAIN) dropped.add(first.floor.id);
    }
  }
  return { twinned: twinned.size, dropped: [...dropped] };
}
