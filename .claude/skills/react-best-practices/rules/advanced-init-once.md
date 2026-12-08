---
title: Initialise the App Once, Not per Mount
impact: LOW-MEDIUM
impactDescription: avoids duplicate initialisation
tags: advanced, initialization, useEffect, app-startup
---

## Initialise the App Once, Not per Mount

App-wide setup that must run once per page load does not belong in a component's
`useEffect(() => …, [])`. Components remount, and under `<StrictMode>` (on in `src/main.tsx`)
React runs every Effect's setup, cleanup and setup again in development.

**Incorrect (runs twice in development, again on every remount):**

```tsx
function Root() {
  useEffect(() => {
    void i18next.init(options);
  }, []);
  // ...
}
```

**Correct (in the entry module, or at module scope):**

This project already works this way:

- `src/main.tsx` creates the router once (`createAppRouter()`) and passes it to `<App>` as a prop.
  Plan 03 adds the atom registry the same way (`AtomRegistry.make()` in `src/main.tsx`, a
  `registry` prop on `App`). Tests pass a fresh one to each render.
- `src/i18n/i18n.ts` initialises i18next when the module is first imported and exports the
  promise (`i18nReady`).

Prefer passing the created object down (as a prop or through a provider) over a module-level
singleton: tests then get a fresh instance each time.

A guard flag (`let didInit = false` checked inside an Effect) also works, but it hides the setup in
a component and leaks between tests; use it only when the setup needs something that exists only
after the first render.

An Effect that subscribes to something and cleans up correctly is fine under StrictMode's double
run; that is what the double run checks. Do not add a guard to silence it.

Reference: [Initializing the application](https://react.dev/learn/you-might-not-need-an-effect#initializing-the-application)
