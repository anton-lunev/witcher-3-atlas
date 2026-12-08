---
title: Let the Compiler Memoize
impact: HIGH
impactDescription: hand-written memoization is noise the compiler already does, and a second set of dependencies to get wrong
tags: rerender, react-compiler, useMemo, useCallback, memo
---

## Let the Compiler Memoize

The React Compiler is on (`react({ compiler: true })` in `vite.config.ts`). It memoizes values,
callbacks and JSX computed during render. Do not add `useMemo`, `useCallback` or `memo` by hand
without a measured reason (roadmap, Global constraints). If one is ever added,
`react/preserve-manual-memoization` and `react/memo-dependencies` check it.

**Incorrect:**

```tsx
const isBusy = useMemo(() => pending > 0 || saving, [pending, saving]);
const onChoose = useCallback((id: FeatureId) => setSearch({ sel: id }), [setSearch]);
export const PinRow = memo(function PinRow(props: PinRowProps) { /* … */ });
```

**Correct:**

```tsx
const isBusy = pending > 0 || saving;
const onChoose = (id: FeatureId) => setSearch({ sel: id });
export function PinRow(props: PinRowProps) { /* … */ }
```

This one rule replaces three of the sources' rules: `rerender-simple-expression-in-memo` (never
wrap a cheap primitive in `useMemo`), `rendering-hoist-jsx` (moving static JSX such as a skeleton
`<div>` to module scope "to avoid re-creation": the compiler caches JSX without dependencies after
the first render, so leave it in the component), and the `useMemo` half of
`rerender-split-combined-hooks`.

What still matters:

- **Stay within the Rules of React.** Render is pure, `ref.current` is not read or written during
  render, props, state and hook arguments are not mutated. The compiler skips a component that
  breaks them, and the lint rules (`react/purity`, `react/refs`, `react/immutability` and the
  others in `.oxlintrc.json`) report it.
- **Do not make correctness depend on memoization.** The compiler can be switched (the Babel
  fallback in `docs/stack.md`) or turned off per component with `"use no memo"`. Identity that
  must persist (a debounced function, an object an external system holds) lives in a ref, a lazy
  `useState` initializer or module scope (`advanced-event-handler-refs`).
- **Structure still beats memoization.** Move work below an early return into the child that needs
  it (`rerender-extract-to-child`), and keep default props stable (`rerender-hoist-default-props`).
- **When a compiled component misbehaves:** add `"use no memo"` to that component; if that does
  not fix it, switch to the Babel compiler as `docs/stack.md` describes and record why (roadmap,
  Global constraints).
- Libraries the compiler cannot memoize safely are skipped and reported
  (`react/incompatible-library`); `docs/stack.md` names `useVirtualizer` from TanStack Virtual as
  one.
