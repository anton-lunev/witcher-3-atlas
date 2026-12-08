---
title: Build an Index Map for Repeated Lookups
impact: LOW-MEDIUM
impactDescription: O(n) per lookup to O(1)
tags: javascript, map, indexing
---

## Build an Index Map for Repeated Lookups

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Repeated `.find()` by the same key is O(n) each time. Build a `Map` once.

**Incorrect:**

```ts
function withQuests(features: ReadonlyArray<FeatureRow>, quests: ReadonlyArray<Quest>) {
  return features.map((feature) => ({
    feature,
    quest: quests.find((quest) => quest.id === feature.questId),
  }));
}
```

**Correct:**

```ts
function withQuests(features: ReadonlyArray<FeatureRow>, quests: ReadonlyArray<Quest>) {
  const questById = new Map(quests.map((quest) => [quest.id, quest]));
  return features.map((feature) => ({
    feature,
    quest: feature.questId === undefined ? undefined : questById.get(feature.questId),
  }));
}
```

`Map.get` returns `T | undefined`; handle the missing case, never assert it away. When the same
index serves many renders, build it where the data is loaded (in the data service or a derived
atom), not in each component. The names are illustrative.
