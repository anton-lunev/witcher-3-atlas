---
title: Cache Property Access in Loops
impact: LOW-MEDIUM
impactDescription: fewer lookups per iteration
tags: javascript, loops, optimization
---

## Cache Property Access in Loops

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Read a deep property once before a hot loop instead of on every iteration.

**Incorrect (three lookups per iteration):**

```ts
for (const feature of features) {
  draw(feature, options.style.marker.radius);
}
```

**Correct (one lookup):**

```ts
const radius = options.style.marker.radius;
for (const feature of features) {
  draw(feature, radius);
}
```

Engines often do this for you; change code for it only when a profile shows the loop.
