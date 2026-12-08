---
title: Cache Repeated Pure Function Calls
impact: MEDIUM
impactDescription: avoids recomputing the same result
tags: javascript, cache, memoization
---

## Cache Repeated Pure Function Calls

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

When a pure, measurably slow function is called many times with the same input (per row of a long
list, per render), cache its result in a module-level `Map`. This is not `useMemo`: it works in
utilities and handlers too, and the React Compiler already caches values inside components.

```ts
const MAX_ENTRIES = 5000;
const normalized = new Map<string, string>();

export function normalizeCached(text: string): string {
  const hit = normalized.get(text);
  if (hit !== undefined) return hit;
  const result = normalizeForSearch(text);
  if (normalized.size >= MAX_ENTRIES) normalized.clear();
  normalized.set(text, result);
  return result;
}
```

- Use `get` and compare with `undefined`, not `has` followed by `get(…)!`: the non-null assertion
  is not allowed in this project, and one lookup is cheaper than two.
- Bound the cache. Game strings change with the locale, so an unbounded cache keyed by text grows
  for every locale the user visits.
- Only for pure functions. Never cache something that reads changing state (Vercel's example
  caches a cookie read, dropped here).

`normalizeForSearch` is illustrative.
