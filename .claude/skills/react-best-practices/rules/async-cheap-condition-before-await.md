---
title: Check Cheap Conditions Before Awaiting
impact: MEDIUM
impactDescription: skips async work when a synchronous guard already fails
tags: async, await, short-circuit, conditional
---

## Check Cheap Conditions Before Awaiting

When a branch needs both an awaited value and a cheap synchronous condition (a prop, an argument,
state already in memory), test the cheap condition first. Otherwise you pay for the async call even
when the branch can never run.

This is a special case of `async-defer-await`.

**Incorrect:**

```ts
const folder = await loadSaveFolder();

if (syncEnabled && folder !== undefined) {
  // ...
}
```

**Correct:**

```ts
if (syncEnabled) {
  const folder = await loadSaveFolder();
  if (folder !== undefined) {
    // ...
  }
}
```

Keep the original order when the synchronous condition is expensive, depends on the awaited value,
or when side effects must run in a fixed order.

`loadSaveFolder` is an illustrative name.
