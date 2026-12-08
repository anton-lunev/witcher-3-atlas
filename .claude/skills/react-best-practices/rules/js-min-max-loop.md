---
title: A Loop for Min or Max, Not a Sort
impact: LOW
impactDescription: O(n) instead of O(n log n)
tags: javascript, arrays, sorting
---

## A Loop for Min or Max, Not a Sort

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Finding the smallest or largest item needs one pass. Sorting copies and orders the whole array.

**Incorrect:**

```ts
function nearest(features: ReadonlyArray<FeatureRow>, at: Coordinate): FeatureRow | undefined {
  return features.toSorted((a, b) => distance(a, at) - distance(b, at))[0];
}
```

**Correct:**

```ts
function nearest(features: ReadonlyArray<FeatureRow>, at: Coordinate): FeatureRow | undefined {
  let best: FeatureRow | undefined;
  let bestDistance = Number.POSITIVE_INFINITY;
  for (const feature of features) {
    const d = distance(feature, at);
    if (d < bestDistance) {
      best = feature;
      bestDistance = d;
    }
  }
  return best;
}
```

The `for…of` form needs no index access, so it is clean under `noUncheckedIndexedAccess`, and an
empty array returns `undefined` without a special case.

`Math.min(...values)` is fine for short arrays of numbers, but spreading a very large array can
throw (the argument count is limited). Picking the feature under the pointer on the map is
OpenLayers' job (`map.forEachFeatureAtPixel`, a vector source's `getClosestFeatureToCoordinate`,
both in `ol` 10.11.0); this rule is for your
own lists. The names are illustrative.
