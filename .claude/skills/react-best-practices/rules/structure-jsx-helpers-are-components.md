---
title: JSX-Returning Helpers Must Be Components
impact: MEDIUM
impactDescription: renderX helpers hide component boundaries and skip React's naming
tags: structure, components, naming, jsx
---

## JSX-Returning Helpers Must Be Components

A reusable function that returns JSX is a component: PascalCase, used as `<Foo />`. Lowercase
helpers compute values or props, not trees.

**Incorrect:**

```tsx
type MarkerKind = "pin" | "cluster";

const renderMarkerLabel = (text: string, kind: MarkerKind) => (
  <span className={labelClass(kind)}>{text}</span>
);

export function Marker({ text, kind }: { readonly text: string; readonly kind: MarkerKind }) {
  return <div>{renderMarkerLabel(text, kind)}</div>;
}
```

**Correct:**

```tsx
function MarkerLabel({ text, kind }: { readonly text: string; readonly kind: MarkerKind }) {
  return <span className={labelClass(kind)}>{text}</span>;
}

export function Marker({ text, kind }: { readonly text: string; readonly kind: MarkerKind }) {
  return (
    <div>
      <MarkerLabel text={text} kind={kind} />
    </div>
  );
}
```

Keep a lowercase helper only when it does not return JSX:

```tsx
const labelClass = (kind: MarkerKind) => (kind === "pin" ? "text-xs" : "text-sm");
```

One-off JSX inline in the parent is fine. The smell is `renderSomething(...)` with props-like
arguments, especially reused across branches.

Related: `rerender-no-inline-components` (do not define components inside components). This rule
is about naming and calling extracted JSX.
