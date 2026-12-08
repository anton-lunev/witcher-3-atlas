---
title: Check Lengths Before Comparing Arrays
impact: MEDIUM-HIGH
impactDescription: skips expensive comparisons when lengths differ
tags: javascript, arrays, comparison
---

## Check Lengths Before Comparing Arrays

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Before sorting, serialising or deep-comparing two arrays, compare their lengths: different
lengths mean different arrays.

**Incorrect (always sorts, mutates both inputs):**

```ts
function hasChanged(current: string[], original: string[]): boolean {
  return current.sort().join() !== original.sort().join();
}
```

**Correct:**

```ts
function hasChanged(current: ReadonlyArray<string>, original: ReadonlyArray<string>): boolean {
  if (current.length !== original.length) return true;
  const a = current.toSorted();
  const b = original.toSorted();
  return a.some((value, index) => value !== b[index]);
}
```

`ReadonlyArray` parameters make the mutating `.sort()` a type error; `.toSorted()` returns a copy
(`js-tosorted-immutable`). `b[index]` is `string | undefined` under `noUncheckedIndexedAccess`,
which the comparison handles.
