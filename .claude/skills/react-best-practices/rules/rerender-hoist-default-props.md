---
title: Hoist Non-Primitive Default Props to Constants
impact: MEDIUM
impactDescription: a default array, object or function is a new value on every render
tags: rerender, props, defaults, effects
---

## Hoist Non-Primitive Default Props to Constants

A default value written in the parameter list (`hidden = []`, `style = {}`, `onClose = () => {}`)
is created again on every render in which the caller omits the prop. An Effect that depends on it
re-runs every render, and a child that compares it sees a change each time.

**Incorrect (the Effect re-runs on every render when `hidden` is omitted):**

```tsx
function PinLayer({ hidden = [] }: { readonly hidden?: ReadonlyArray<string> }) {
  const map = useMap();
  useEffect(() => {
    applyHiddenCategories(map, hidden);
  }, [map, hidden]);
  return null;
}
```

**Correct (one constant, one identity):**

```tsx
const NO_CATEGORIES: ReadonlyArray<string> = [];

function PinLayer({ hidden = NO_CATEGORIES }: { readonly hidden?: ReadonlyArray<string> }) {
  const map = useMap();
  useEffect(() => {
    applyHiddenCategories(map, hidden);
  }, [map, hidden]);
  return null;
}
```

Whether the compiler already caches such a default was not checked in this project. A module
constant is correct either way and costs nothing. Vercel's version frames this as restoring
`memo()`; here there is no `memo()` (`rerender-no-manual-memo`).
