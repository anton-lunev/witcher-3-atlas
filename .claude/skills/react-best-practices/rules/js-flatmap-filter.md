---
title: flatMap to Map and Filter in One Pass
impact: LOW-MEDIUM
impactDescription: no intermediate array, a correct type
tags: javascript, arrays, flatMap, filter
---

## flatMap to Map and Filter in One Pass

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

`.map(…).filter(Boolean)` walks the array twice and builds an intermediate array. It also keeps
`null` in the type: `filter(Boolean)` does not narrow `(string | null)[]` to `string[]`.

**Incorrect (two passes, wrong type):**

```ts
const names = features.map((f) => (f.nameId === undefined ? null : textOf(strings, f.nameId))).filter(Boolean);
```

**Correct (one pass, `string[]`):**

```ts
const names = features.flatMap((f) => (f.nameId === undefined ? [] : [textOf(strings, f.nameId)]));
```

**Parsing and skipping invalid input:**

```ts
const numbers = parts.flatMap((part) => {
  const n = Number.parseInt(part, 10);
  return Number.isNaN(n) ? [] : [n];
});
```

Outside hot paths, `.filter((x) => x !== null)` is also fine: TypeScript infers the type predicate
from that arrow. The field names are illustrative; `textOf` is from `src/data/names.ts` (planned).
