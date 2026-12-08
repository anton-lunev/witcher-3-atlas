---
title: Subscribe to Derived State, Not Raw Values
impact: MEDIUM
impactDescription: re-renders when the answer changes, not on every input change
tags: rerender, derived-state, media-query, atoms
---

## Subscribe to Derived State, Not Raw Values

Subscribe to the boolean or small value a component needs, not to a continuous value it derives
from.

**Incorrect (re-renders on every pixel of resize):**

```tsx
function Sidebar() {
  const width = useWindowWidth();
  const isNarrow = width < 768;
  return <nav className={isNarrow ? "narrow" : "wide"} />;
}
```

**Best for layout: no JavaScript at all.** Use a CSS media query, or Tailwind's responsive
variants once Tailwind is set up (planned): `className="w-full md:w-80"`.

**When JavaScript needs it: subscribe to the media query's boolean:**

```tsx
const narrowQuery = window.matchMedia("(max-width: 767px)");

function subscribeNarrow(onChange: () => void) {
  narrowQuery.addEventListener("change", onChange);
  return () => narrowQuery.removeEventListener("change", onChange);
}

export function useIsNarrow(): boolean {
  return useSyncExternalStore(subscribeNarrow, () => narrowQuery.matches);
}
```

Module-level `window` access is fine: there is no server render.

**Atoms:** `useAtomValue(atom, select)` takes a selector, and the component re-renders only when
the selected value changes (`Object.is`). Select a count or a boolean instead of reading the whole
value. This was read in the `@effect/atom-react` 4.2.1 source, not prototyped in this project.
