---
title: One Effect per Synchronization
impact: MEDIUM
impactDescription: an Effect with two jobs re-runs both when either input changes
tags: rerender, useEffect, dependencies
---

## One Effect per Synchronization

When one Effect does independent jobs with different dependencies, split it. A combined Effect
re-runs every job when any dependency changes.

**Incorrect (changing the title re-applies the layer):**

```tsx
useEffect(() => {
  showBaseLayer(map, layer);
  document.title = title;
}, [map, layer, title]);
```

**Correct (each Effect runs on its own inputs):**

```tsx
useEffect(() => {
  showBaseLayer(map, layer);
}, [map, layer]);

useEffect(() => {
  document.title = title;
}, [title]);
```

`showBaseLayer` is Plan 03's function in `src/map/layers.ts` (planned). `title` comes from
`t(...)`; the document title is user-visible text too.

Vercel's version applies the same split to `useMemo`. That half is dropped: there is no hand-written
`useMemo` here (`rerender-no-manual-memo`).
