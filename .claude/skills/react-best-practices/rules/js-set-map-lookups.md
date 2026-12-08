---
title: Set or Map for Repeated Membership Checks
impact: LOW-MEDIUM
impactDescription: O(n) per check to O(1)
tags: javascript, set, map, data-structures
---

## Set or Map for Repeated Membership Checks

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

`array.includes` inside a loop is O(n) per check. Convert the array to a `Set` once.

**Incorrect:**

```ts
const visible = features.filter((f) => !filters.hiddenCategories.includes(f.category));
```

**Correct:**

```ts
const hidden = new Set(filters.hiddenCategories);
const visible = features.filter((f) => !hidden.has(f.category));
```

For a handful of entries, `includes` is just as fast; the gain is for long arrays or many checks.
`filters` is the shape of the planned `filtersAtom` (Plan 04); `category` is illustrative.
