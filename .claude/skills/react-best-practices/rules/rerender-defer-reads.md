---
title: Don't Subscribe to State You Only Read in a Callback
impact: LOW
impactDescription: avoids re-renders of components that only write
tags: rerender, atoms, url, subscriptions
---

## Don't Subscribe to State You Only Read in a Callback

A hook that subscribes re-renders its component whenever the value changes. If a component only
writes a value, or reads it only inside an event handler, prefer a form that does not subscribe,
when one exists.

- **Atoms.** A component that only writes an atom can use `useAtomSet` instead of `useAtom`.
  `useAtomSet` mounts the atom but does not re-render on its changes, and its setter takes a value
  or an updater function. This was read in the `@effect/atom-react` 4.2.1 source, not prototyped:
  the plans use `useAtom` and `useAtomValue`. Prototype it before relying on it.
- **URL state.** Read and write it through the router: `useRegionSearch()` in `src/state/url.ts`
  (planned, Plan 03). Never parse `window.location` for state, in render or in a handler. The
  router's validated values are the only typed form; a raw read bypasses the per-field validation
  and the branded types.

Vercel's version reads `window.location.search` in a click handler to avoid subscribing to
`useSearchParams`. That part is dropped: it conflicts with the rule above.

With the compiler, an extra render of a small component is cheap. Apply this where a profile shows
a component re-rendering for a value it never displays.
