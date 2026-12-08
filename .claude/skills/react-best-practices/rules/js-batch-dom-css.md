---
title: Avoid Layout Thrashing
impact: MEDIUM
impactDescription: prevents forced synchronous layouts
tags: javascript, dom, css, reflow, layout-thrashing
---

## Avoid Layout Thrashing

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Reading a layout property (`offsetWidth`, `getBoundingClientRect()`, `getComputedStyle()`) after a
style write forces a synchronous layout. Interleaving writes and reads in a loop or a pointer
handler forces one per read.

**Incorrect (each read forces a layout):**

```ts
function resize(element: HTMLElement) {
  element.style.width = "100px";
  const width = element.offsetWidth;
  element.style.height = "200px";
  const height = element.offsetHeight;
  return { width, height };
}
```

**Correct (all reads, then all writes):**

```ts
function resize(element: HTMLElement) {
  const { width } = element.getBoundingClientRect();
  element.style.width = "100px";
  element.style.height = "200px";
  return width;
}
```

**Better (a class, decided in render):**

```tsx
function Box({ highlighted, children }: { highlighted: boolean; children: ReactNode }) {
  return <div className={highlighted ? "box box-highlighted" : "box"}>{children}</div>;
}
```

Prefer classes over inline style writes from Effects. A tooltip that follows the pointer over the
map uses an OpenLayers overlay, which positions itself; do not measure the DOM on every
`pointermove`.

Reference: [What forces layout / reflow](https://gist.github.com/paulirish/5d52fb081b3570c81e3a)
