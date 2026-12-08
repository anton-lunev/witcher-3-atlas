---
title: Defer Non-Critical Work to Idle Time
impact: MEDIUM
impactDescription: keeps input and paint responsive
tags: javascript, scheduling, requestIdleCallback
---

## Defer Non-Critical Work to Idle Time

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Work the user is not waiting for can run when the browser is idle, through `requestIdleCallback`.

**Incorrect (blocks the interaction):**

```ts
function onSelect(id: FeatureId) {
  select(id);
  warmNeighbourTiles(id);
  recordRecent(id);
}
```

**Correct:**

```ts
function onSelect(id: FeatureId) {
  select(id);
  scheduleIdle(() => warmNeighbourTiles(id));
  scheduleIdle(() => recordRecent(id));
}
```

**Long work in chunks:**

```ts
function processInIdleChunks<T>(items: ReadonlyArray<T>, process: (item: T) => void) {
  let index = 0;
  const step = (deadline: IdleDeadline) => {
    while (index < items.length && deadline.timeRemaining() > 0) {
      const item = items[index];
      if (item !== undefined) process(item);
      index++;
    }
    if (index < items.length) requestIdleCallback(step);
  };
  requestIdleCallback(step);
}
```

**Fallback** (Safari shipped `requestIdleCallback` late; check the browsers the project supports):

```ts
function scheduleIdle(work: () => void): void {
  if (typeof requestIdleCallback === "function") requestIdleCallback(() => work());
  else setTimeout(work, 1);
}
```

Pass `{ timeout }` when the work must happen within a bound even on a busy page.

A candidate here is building the search index (56 ms for 13,800 strings in the `docs/stack.md`
measurement) before the user opens search. Measure before and after. Not for anything the user is
waiting to see. The names are illustrative.
