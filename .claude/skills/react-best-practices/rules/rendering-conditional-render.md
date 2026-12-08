---
title: Explicit Conditions in JSX
impact: LOW
impactDescription: prevents rendering 0 or NaN
tags: rendering, conditional, jsx, falsy-values
---

## Explicit Conditions in JSX

Use a ternary or a boolean comparison instead of `&&` when the left side can be `0`, `NaN` or an
empty string: React renders `0` and `NaN` as text.

**Incorrect (renders "0" when the count is 0):**

```tsx
function Badge({ count }: { count: number }) {
  return <div>{count && <span className="badge">{count}</span>}</div>;
}
```

**Correct (renders nothing when the count is 0):**

```tsx
function Badge({ count }: { count: number }) {
  return <div>{count > 0 ? <span className="badge">{count}</span> : null}</div>;
}
```

`&&` is fine when the left side is a `boolean`. A visible number that a user reads goes through
`t(…)` with a count, or `Intl.NumberFormat`, not raw `{count}` (`i18n-best-practices`).
