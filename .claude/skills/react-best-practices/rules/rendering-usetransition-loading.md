---
title: useTransition's isPending Instead of a Manual Loading Flag
impact: LOW
impactDescription: a pending indicator that actually shows
tags: rendering, transitions, useTransition, loading, state
---

## useTransition's isPending Instead of a Manual Loading Flag

For a slow **local** update (regrouping or resorting a long in-memory list), mark the update as a
transition and show `isPending`. A flag set to `true` and back to `false` in the same handler is
batched into one render and never paints.

**Incorrect (the flag never shows, and the click blocks):**

```tsx
function FeatureTable({ features }: { features: ReadonlyArray<FeatureRow> }) {
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [isSorting, setIsSorting] = useState(false);
  const rows = sortRows(features, sortKey);

  const changeSort = (next: SortKey) => {
    setIsSorting(true);
    setSortKey(next);
    setIsSorting(false);
  };

  return <Table rows={rows} busy={isSorting} onSort={changeSort} />;
}
```

**Correct (the old rows stay interactive while the new order renders):**

```tsx
function FeatureTable({ features }: { features: ReadonlyArray<FeatureRow> }) {
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [isPending, startTransition] = useTransition();
  const rows = sortRows(features, sortKey);

  const changeSort = (next: SortKey) => {
    startTransition(() => {
      setSortKey(next);
    });
  };

  return <Table rows={rows} busy={isPending} onSort={changeSort} />;
}
```

The sorted rows are derived during render, not stored in state (`rerender-derived-state-no-effect`).

**Not for loads or the URL.** Vercel's example wraps a `fetch` in `startTransition`; here data
comes from atoms with their own pending state (`client-data-through-atoms`). External-store updates
(atoms, `useSyncExternalStore`) cannot be non-blocking; React renders them synchronously, so a
transition around them does not help. Whether a TanStack Router search update runs as a transition
is not verified.

The names are illustrative. See also `rerender-transitions`.
Reference: [useTransition](https://react.dev/reference/react/useTransition)
