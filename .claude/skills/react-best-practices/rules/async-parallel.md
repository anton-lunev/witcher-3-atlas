---
title: Run Independent Operations Concurrently
impact: CRITICAL
impactDescription: one round trip instead of N
tags: async, parallelization, promises, waterfalls, effect
---

## Run Independent Operations Concurrently

When async operations do not depend on each other, start them together.

**Incorrect (three round trips in sequence):**

```ts
const entry = await readJson(entryPath);
const strings = await readJson(stringsPath);
const coverage = await readJson(coveragePath);
```

**Correct (one round trip):**

```ts
const [entry, strings, coverage] = await Promise.all([
  readJson(entryPath),
  readJson(stringsPath),
  readJson(coveragePath),
]);
```

**Effect does not do this by default.** In `effect` 4.2.1, `Effect.all` runs its effects one after
another unless you pass a concurrency option (`{ concurrency: number | "unbounded" }`; the default
is 1, in `internal/effect.ts`). Read `node_modules/effect/AGENTS.md` before writing that code, and
bound the concurrency when the list is long (a tool reading hundreds of game files).

`Promise.all` rejects on the first failure and leaves the others running; use
`Promise.allSettled` when every result is needed.

In components, loads go through atoms; two components reading two atoms already load in parallel
(`client-parallel-loads`). The names in the examples are illustrative.
