---
title: Start Dependent Work as Soon as Its Input Exists
impact: MEDIUM
impactDescription: overlaps work that waited for an unrelated result
tags: async, parallelization, dependencies
---

## Start Dependent Work as Soon as Its Input Exists

When B depends on A but C does not, start A and C together, and start B from A's result, not after
both finish. Do not install a helper library (Vercel's version suggests `better-all`).

**Incorrect (the features wait for the strings):**

```ts
const [region, strings] = await Promise.all([loadRegion(regionId), loadStrings(locale)]);
const features = await loadFeatures(region.featuresPath);
```

**Correct (strings and features overlap):**

```ts
const regionPromise = loadRegion(regionId);
const featuresPromise = regionPromise.then((region) => loadFeatures(region.featuresPath));

const [region, strings, features] = await Promise.all([
  regionPromise,
  loadStrings(locale),
  featuresPromise,
]);
```

**Per item:** when each item needs two steps, chain the second step onto each item's first step,
so a fast item does not wait for the slowest one:

```ts
const pages = await Promise.all(ids.map((id) => loadHeader(id).then((header) => loadBody(header))));
```

The same applies to Effect code: express the dependency inside one effect per item and run the
items with an explicit concurrency (`async-parallel`). In the app, the `AtlasData` service owns
these dependencies (Plan 03), so components do not chain loads (`client-parallel-loads`).

The names in the examples are illustrative.
