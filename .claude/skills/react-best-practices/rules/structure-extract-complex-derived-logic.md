---
title: Extract Complex Derived Logic
impact: HIGH
impactDescription: operator soup hides rules and makes reviewers guess the final value
tags: structure, readability, derived-state, control-flow
---

## Extract Complex Derived Logic

When render (or a reducer, a hook or a schema-driven helper) derives a flag, a view model or a
view, keep the derivation readable. Long mixes of `&&` and `||`, nested ternaries, `??` and `?.`,
spreads and `let` reassignment belong in named helpers with guard clauses, or, when they choose
JSX, in a small component.

A one-line ternary that picks between two values is fine. Extract when a branch grows a body,
chooses structure, or would need a type assertion because the condition did not narrow (this
project allows no `as` except `as const`: restructure until TypeScript narrows).

**Incorrect:**

```tsx
const showFloorPicker =
  (panel === "interior" && floors.length > 1 && !isSearching) ||
  (panel === "feature" && selected?.kind === "entrance" && floors.length > 1 && !isSearching);

const body = isLoading ? <Skeleton /> : error ? <LoadError /> : floorId !== undefined ? <FloorView floorId={floorId} /> : <Empty />;
```

**Correct:**

```tsx
function shouldShowFloorPicker(panel: Panel, floors: ReadonlyArray<FloorId>, selected: Feature | undefined, isSearching: boolean) {
  if (isSearching || floors.length < 2) return false;
  if (panel === "interior") return true;
  if (panel === "feature") return selected?.kind === "entrance";
  return false;
}

function PanelBody({ isLoading, error, floorId }: PanelState) {
  if (isLoading) return <Skeleton />;
  if (error) return <LoadError />;
  if (floorId !== undefined) return <FloorView floorId={floorId} />;
  return <Empty />;
}
```

Treat `let result = …; if (…) result = …` as a smell: return from a helper so the call site gets
one `const`.

Keep helpers in the same file unless another domain truly shares the concept. Do not build a
generic utility layer for one condition.

Pairs with `rerender-derived-state-no-effect` (where the value lives),
`structure-early-return-one-wrapper` (how exclusive views return) and
`structure-jsx-helpers-are-components` (why `PanelBody` is a component, not `getPanelBody()`).
