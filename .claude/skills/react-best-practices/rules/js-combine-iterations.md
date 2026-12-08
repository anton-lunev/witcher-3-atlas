---
title: Combine Multiple Array Iterations
impact: LOW-MEDIUM
impactDescription: one pass instead of several
tags: javascript, arrays, loops
---

## Combine Multiple Array Iterations

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Several `.filter()` calls over the same large array walk it several times. One loop does it once.

**Incorrect (three passes):**

```ts
const quests = features.filter((f) => f.category === "quest");
const hidden = features.filter((f) => hiddenIds.has(f.id));
const unnamed = features.filter((f) => f.nameId === undefined);
```

**Correct (one pass):**

```ts
const quests: FeatureRow[] = [];
const hidden: FeatureRow[] = [];
const unnamed: FeatureRow[] = [];
for (const f of features) {
  if (f.category === "quest") quests.push(f);
  if (hiddenIds.has(f.id)) hidden.push(f);
  if (f.nameId === undefined) unnamed.push(f);
}
```

The chained form reads better; keep it unless the array is large and a profile shows the cost.
The field names are illustrative.
