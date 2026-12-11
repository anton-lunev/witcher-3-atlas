import { memoize } from "effect/Function";
import type { Feature } from "./schema.ts";

// The first item of each key wins, as `find` would answer.
export function firstBy<K, T>(items: ReadonlyArray<T>, keyOf: (item: T) => K): ReadonlyMap<K, T> {
  const index = new Map<K, T>();
  for (const item of items) {
    const key = keyOf(item);
    if (!index.has(key)) index.set(key, item);
  }
  return index;
}

// Built once per pin array: the catalog keeps each array's identity until its data changes.
export const pinsById = memoize((pins: ReadonlyArray<Feature>): ReadonlyMap<string, Feature> =>
  firstBy(pins, ({ id }) => id),
);
