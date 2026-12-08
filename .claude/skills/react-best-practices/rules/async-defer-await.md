---
title: Defer Await Until Needed
impact: MEDIUM
impactDescription: avoids blocking code paths that do not use the result
tags: async, await, conditional
---

## Defer Await Until Needed

Move an `await` into the branch that uses its result, so the other branches return without
waiting.

**Incorrect (both branches wait):**

```ts
async function exportPins(regionId: RegionId, format: "csv" | "skip"): Promise<ExportResult> {
  const features = await loadFeatures(regionId);

  if (format === "skip") {
    return { skipped: true };
  }

  return { skipped: false, text: toCsv(features) };
}
```

**Correct (only the branch that needs the data waits):**

```ts
async function exportPins(regionId: RegionId, format: "csv" | "skip"): Promise<ExportResult> {
  if (format === "skip") {
    return { skipped: true };
  }

  const features = await loadFeatures(regionId);
  return { skipped: false, text: toCsv(features) };
}
```

It pays most when the skipped branch is common or the deferred call is expensive. Combined with a
cheap synchronous guard, see `async-cheap-condition-before-await`.

In this project, manifest and string loads are atoms and the `AtlasData` service (Plan 03); this
rule applies to plain `async` functions in tools and in event handlers. The archive's note about
authorization checks is dropped: the atlas has no server.

The names in the examples are illustrative.
