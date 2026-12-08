---
title: Put Interaction Logic in Event Handlers
impact: MEDIUM
impactDescription: avoids Effect re-runs and duplicate side effects
tags: rerender, useEffect, events, side-effects, dependencies
---

## Put Interaction Logic in Event Handlers

If a side effect is caused by a specific user action (choose, click, drag, submit), run it in that
event handler. Do not model the action as state plus an Effect: the Effect re-runs on unrelated
changes and can repeat the action.

**Incorrect (the choice is modelled as state + Effect):**

```tsx
function SearchPanel() {
  const { setSearch } = useRegionSearch();
  const [chosen, setChosen] = useState<FeatureId | undefined>(undefined);

  useEffect(() => {
    if (chosen !== undefined) setSearch({ sel: chosen });
  }, [chosen, setSearch]);

  return <ResultList onChoose={setChosen} />;
}
```

**Correct (do it in the handler):**

```tsx
function SearchPanel() {
  const { setSearch } = useRegionSearch();
  return <ResultList onChoose={(id) => setSearch({ sel: id })} />;
}
```

`useRegionSearch` and `setSearch` are the URL hooks of `src/state/url.ts` (planned, Plan 03; `sel`
added by Plan 04).

Reference: [Should this code move to an event handler?](https://react.dev/learn/removing-effect-dependencies#should-this-code-move-to-an-event-handler)
