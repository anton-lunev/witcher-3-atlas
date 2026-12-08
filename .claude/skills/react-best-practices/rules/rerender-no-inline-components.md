---
title: Don't Define Components Inside Components
impact: HIGH
impactDescription: prevents a remount on every render
tags: rerender, components, remount
---

## Don't Define Components Inside Components

A component defined inside another is a new component type on every render. React sees a
different type each time and remounts it, destroying its state and DOM. `react/static-components`
reports it as an error.

The usual reason is to reach the parent's variables without passing props. Pass props.

**Incorrect (remounts on every render):**

```tsx
function FeatureCard({ feature, strings }: { readonly feature: Feature; readonly strings: StringsFile }) {
  const Title = () => <h3>{textOf(strings, feature.nameStringId) ?? feature.sourceTag}</h3>;
  return (
    <article>
      <Title />
    </article>
  );
}
```

**Correct (a component at module scope, given props):**

```tsx
function FeatureTitle({ feature, strings }: { readonly feature: Feature; readonly strings: StringsFile }) {
  return <h3>{textOf(strings, feature.nameStringId) ?? feature.sourceTag}</h3>;
}

function FeatureCard({ feature, strings }: { readonly feature: Feature; readonly strings: StringsFile }) {
  return (
    <article>
      <FeatureTitle feature={feature} strings={strings} />
    </article>
  );
}
```

`textOf` is Plan 03's helper in `src/data/names.ts` (planned).

**Symptoms of this bug:** a field loses focus on every keystroke, an animation restarts, an
Effect's cleanup and setup run on every parent render, a scroll position resets.

The same applies to `lazy()`: declare it at module scope (`bundle-dynamic-imports`).
