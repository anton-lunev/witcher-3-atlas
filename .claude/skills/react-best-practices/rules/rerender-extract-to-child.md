---
title: Move Expensive Work Into the Child That Needs It
impact: MEDIUM
impactDescription: an early return then skips the work entirely
tags: rerender, early-return, components
---

## Move Expensive Work Into the Child That Needs It

Work written above an early return runs on every render, including the renders that return
early. Move it into a child component that renders only when its result is shown.

**Incorrect (computes neighbours even while loading):**

```tsx
function FeatureCard({ feature, features, loading }: FeatureCardProps) {
  const neighbours = findNeighbours(feature, features);
  if (loading) return <CardSkeleton />;
  return <NeighbourList neighbours={neighbours} />;
}
```

**Correct (the child computes; the parent's early return skips it):**

```tsx
function Neighbours({ feature, features }: { readonly feature: Feature; readonly features: ReadonlyArray<Feature> }) {
  const neighbours = findNeighbours(feature, features);
  return <NeighbourList neighbours={neighbours} />;
}

function FeatureCard({ feature, features, loading }: FeatureCardProps) {
  if (loading) return <CardSkeleton />;
  return <Neighbours feature={feature} features={features} />;
}
```

Vercel's version (`rerender-memo`) wraps the child in `memo()` and the computation in `useMemo`.
Do not: the compiler memoizes (`rerender-no-manual-memo`). The point that survives is the
structure: work below the early return, in the child.
