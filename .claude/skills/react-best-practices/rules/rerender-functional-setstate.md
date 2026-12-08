---
title: Use Functional setState When the Next State Depends on the Last
impact: MEDIUM
impactDescription: prevents stale-closure bugs in timers, listeners and async callbacks
tags: react, hooks, useState, closures
---

## Use Functional setState When the Next State Depends on the Last

When the next state is computed from the current one, pass an updater (`setItems((current) => …)`)
instead of reading the state variable. A callback that runs later (a timer, a subscription, an
OpenLayers listener, code after an `await`) closes over the value from the render that created it,
which may be stale by then.

**Incorrect (stale `ticks`, and `react/exhaustive-deps` reports the missing dependency):**

```tsx
function Ticker() {
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTicks(ticks + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return <output>{ticks}</output>;
}
```

**Correct:**

```tsx
function Ticker() {
  const [ticks, setTicks] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTicks((current) => current + 1), 1000);
    return () => clearInterval(id);
  }, []);
  return <output>{ticks}</output>;
}
```

In an ordinary event handler that runs once per render, either form works; the updater is still
the safer habit when two updates can happen in one event.

Direct values are fine when the next state does not depend on the last: `setOpen(false)`,
`setQuery(event.target.value)`.

Vercel's version argues for updaters to keep `useCallback` stable. That reason is gone: the
compiler memoizes callbacks and `useCallback` is not written by hand (`rerender-no-manual-memo`).
The correctness reason stays.

The setter returned by `useAtom` also accepts an updater function (read in the
`@effect/atom-react` 4.2.1 source; the plans use the value form).
