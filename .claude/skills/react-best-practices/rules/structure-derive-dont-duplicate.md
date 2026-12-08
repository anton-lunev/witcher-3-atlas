---
title: Derive Props and Arguments, Don't Pass Duplicates
impact: MEDIUM
impactDescription: a duplicate argument is a second source of truth that drifts
tags: structure, props, params, api-design
---

## Derive Props and Arguments, Don't Pass Duplicates

If a component, hook or function can compute a value from a prop or argument it already has, do
not also take that value. Callers will let the pair drift apart.

**Incorrect (`floorCount` is always `floors.length`):**

```tsx
function useFloorStepper({ floors, floorCount }: { readonly floors: ReadonlyArray<FloorId>; readonly floorCount: number }) {
  const last = floorCount - 1;
}
useFloorStepper({ floors, floorCount: floors.length });
```

**Correct:**

```tsx
function useFloorStepper({ floors }: { readonly floors: ReadonlyArray<FloorId> }) {
  const last = floors.length - 1;
}
useFloorStepper({ floors });
```

The same for components: no `itemCount` next to `items`, no `isEmpty` next to a list you can
measure, no `hasFloors` next to `floors`. Pass the source and derive where it is used.

**Smell:** two parameters where one is `other.length`, `!!other`, or `other.map` / `filter`.

For stored derived state and syncing it in an Effect, see `rerender-derived-state-no-effect` and
the `key` reset in `react-patterns.md`.
