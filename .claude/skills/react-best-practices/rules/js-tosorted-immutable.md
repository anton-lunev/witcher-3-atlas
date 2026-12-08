---
title: toSorted() Instead of sort()
impact: MEDIUM-HIGH
impactDescription: prevents mutating props, state and atom values
tags: javascript, arrays, immutability
---

## toSorted() Instead of sort()

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.
The immutability point applies everywhere.

`.sort()` sorts in place. On a prop, state, or a value read from an atom, it mutates data React
and other readers share. `.toSorted()` returns a sorted copy.

**Incorrect (mutates the prop):**

```tsx
function QuestList({ quests }: { quests: Quest[] }) {
  const sorted = quests.sort((a, b) => a.order - b.order);
  return <QuestRows quests={sorted} />;
}
```

**Correct:**

```tsx
function QuestList({ quests }: { quests: ReadonlyArray<Quest> }) {
  const sorted = quests.toSorted((a, b) => a.order - b.order);
  return <QuestRows quests={sorted} />;
}
```

Type props as `ReadonlyArray`: `.sort()` then does not compile. No `useMemo` (the React Compiler
caches it). The project targets ES2023 (`tsconfig.json`), so `toSorted`, `toReversed`,
`toSpliced` and `with` are available without a fallback. Ids, paths and keys compare by code
unit (`<`), never `localeCompare`, as the plans require; whether a list of translated names shown
to the user sorts by locale is a product decision, not something this rule settles. The names are
illustrative.
