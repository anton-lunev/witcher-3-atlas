---
title: Use Lazy State Initialization
impact: MEDIUM
impactDescription: an initializer argument is evaluated on every render
tags: react, hooks, useState, initialization
---

## Use Lazy State Initialization

Pass a function to `useState` for an expensive initial value. An argument expression is evaluated
on every render, even though React uses it only once.

**Incorrect (builds the index on every render):**

```tsx
function SectionNavigator({ sections }: { readonly sections: ReadonlyArray<Section> }) {
  const [order, setOrder] = useState(buildSectionOrder(sections));
  // …
}
```

**Correct (builds it once):**

```tsx
function SectionNavigator({ sections }: { readonly sections: ReadonlyArray<Section> }) {
  const [order, setOrder] = useState(() => buildSectionOrder(sections));
  // …
}
```

Use the function form for expensive structures (indexes, maps, flattened trees) or heavy
transformations. For a primitive (`useState(0)`), a prop (`useState(initial)`) or a cheap literal,
it is unnecessary.

If the value must follow its input after the first render, it is not state: derive it in render
(`rerender-derived-state-no-effect`). Loaded data and its indexes (the search index included) live
in atoms, not component state (`docs/stack.md`, Loading and storing data).

Do not read `localStorage` in an initializer: preferences go through `Atom.kvs` atoms
(`client-localstorage-schema`). The archive's warning that storage is undefined during server
rendering does not apply; there is no server render.
