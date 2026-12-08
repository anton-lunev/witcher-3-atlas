---
title: Narrow Effect Dependencies
impact: LOW
impactDescription: minimizes Effect re-runs
tags: rerender, useEffect, dependencies
---

## Narrow Effect Dependencies

Depend on the primitive an Effect uses, not the whole object, to minimize re-runs.
`react/exhaustive-deps` accepts a property path such as `feature.id`.

**Incorrect (re-runs on any change to `feature`):**

```tsx
useEffect(() => {
  centreOn(map, feature.id);
}, [map, feature]);
```

**Correct (re-runs only when the id changes):**

```tsx
useEffect(() => {
  centreOn(map, feature.id);
}, [map, feature.id]);
```

**For a derived condition, compute it outside the Effect:**

```tsx
// Incorrect: runs on width 767, 766, 765…
useEffect(() => {
  if (width < 768) enableCompactControls();
}, [width]);

// Correct: runs only when the boolean flips
const isCompact = width < 768;
useEffect(() => {
  if (isCompact) enableCompactControls();
}, [isCompact]);
```
