---
title: Return Early When the Result Is Known
impact: LOW-MEDIUM
impactDescription: skips needless work
tags: javascript, functions, early-return
---

## Return Early When the Result Is Known

Scope: measured hot paths only — the map's pointer and drag handlers, long lists, the search index.

Return as soon as the answer is known instead of finishing the loop.

**Incorrect (keeps checking after the first problem):**

```ts
type Check = { readonly valid: true } | { readonly valid: false; readonly code: "no-id" | "no-coords" };

function checkPins(pins: ReadonlyArray<Pin>): Check {
  let code: "no-id" | "no-coords" | undefined;
  for (const pin of pins) {
    if (pin.id === "") code = "no-id";
    if (pin.coords === undefined) code = "no-coords";
  }
  return code === undefined ? { valid: true } : { valid: false, code };
}
```

**Correct (stops at the first problem):**

```ts
function checkPins(pins: ReadonlyArray<Pin>): Check {
  for (const pin of pins) {
    if (pin.id === "") return { valid: false, code: "no-id" };
    if (pin.coords === undefined) return { valid: false, code: "no-coords" };
  }
  return { valid: true };
}
```

Return codes, not English messages: the UI turns a code into text with `t(…)`. Decoding data
against a schema is Effect Schema's job, not a hand-written loop.

`Pin` is illustrative.
