---
title: Use useDeferredValue When a Render Lags Behind Input
impact: MEDIUM
impactDescription: keeps the input responsive while a heavy result renders
tags: rerender, useDeferredValue, concurrent
---

## Use useDeferredValue When a Render Lags Behind Input

When typing drives an expensive render, render the expensive part from a deferred copy of the
input. React renders the input first and the deferred result when it can.

**Incorrect (the input waits for the table on every keystroke):**

```tsx
function FeatureTable({ features }: { readonly features: ReadonlyArray<Feature> }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState("");
  const rows = features.filter((feature) => feature.sourceTag.includes(filter));
  return (
    <>
      <input value={filter} onChange={(event) => setFilter(event.target.value)} aria-label={t("table.filter")} />
      <Rows rows={rows} />
    </>
  );
}
```

**Correct (the input stays urgent; the table follows):**

```tsx
function FeatureTable({ features }: { readonly features: ReadonlyArray<Feature> }) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState("");
  const deferredFilter = useDeferredValue(filter);
  const rows = features.filter((feature) => feature.sourceTag.includes(deferredFilter));
  const isStale = filter !== deferredFilter;
  return (
    <>
      <input value={filter} onChange={(event) => setFilter(event.target.value)} aria-label={t("table.filter")} />
      <div className={isStale ? "opacity-70" : undefined}>
        <Rows rows={rows} />
      </div>
    </>
  );
}
```

Vercel's version wraps the filter in `useMemo` "or it still runs on every render". Do not: the
compiler memoizes values computed in render (`rerender-no-manual-memo`).

Use it where a measured render lags: a long table, re-clustering many pins. The atlas's search
does not need it: the chosen MiniSearch settings answered in 1.4 ms at p95 and the list shows at
most 10 results (`docs/stack.md`, Search; roadmap constants).

Reference: [React useDeferredValue](https://react.dev/reference/react/useDeferredValue)
