---
title: Effect Events Stay Out of Dependency Arrays
impact: LOW
impactDescription: avoids Effect re-runs and lint errors
tags: advanced, hooks, useEffectEvent, dependencies, effects
---

## Effect Events Stay Out of Dependency Arrays

The function `useEffectEvent` returns has no stable identity: React returns a new wrapper on every
render (each wrapper calls the latest handler). Do not list it in an Effect's dependencies; list
the reactive values, and call the Effect Event from the Effect or from a subscription the Effect
creates.

**Incorrect (the Effect Event as a dependency):**

```tsx
function useRegionLoaded(regionId: RegionId, onLoaded: () => void) {
  const handleLoaded = useEffectEvent(onLoaded);
  useEffect(() => {
    const subscription = watchRegion(regionId, handleLoaded);
    return () => subscription.close();
  }, [regionId, handleLoaded]);
}
```

**Correct (only the reactive value):**

```tsx
function useRegionLoaded(regionId: RegionId, onLoaded: () => void) {
  const handleLoaded = useEffectEvent(onLoaded);
  useEffect(() => {
    const subscription = watchRegion(regionId, handleLoaded);
    return () => subscription.close();
  }, [regionId]);
}
```

The project's lint (`react/exhaustive-deps`) reports the incorrect form as an error. `watchRegion`
is illustrative.

Reference: [useEffectEvent](https://react.dev/reference/react/useEffectEvent)
