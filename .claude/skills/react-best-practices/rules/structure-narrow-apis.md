---
title: Keep Input and Output APIs Narrow
impact: HIGH
impactDescription: wide APIs hide mixed jobs and couple callers to fields they never use
tags: structure, api-design, props, hooks
---

## Keep Input and Output APIs Narrow

A component, hook or helper exposes one cohesive API. Many unrelated props, arguments or returned
fields mean it owns too much. Wrapping the same list in one options object does not narrow it.

There is no magic count. Judge cohesion: can you name the unit without "and"?

**Incorrect (one hook owns search, filtering, selection and the floor):**

```tsx
function useRegionController(options: {
  readonly regionId: RegionId;
  readonly query: string;
  readonly hiddenCategories: ReadonlyArray<string>;
  readonly selectedId: FeatureId | undefined;
}) {
  // load, search, filter, select, pick a floor
  return { features, results, setQuery, visible, toggleCategory, selected, select, floor, setFloor };
}
```

**Correct (focused hooks; the page composes):**

```tsx
function useFeatureSearch(regionId: RegionId) { /* query + results */ }
function useVisibleFeatures(regionId: RegionId) { /* features minus hidden categories */ }
function useFloorChoice(featureId: FeatureId | undefined) { /* floors + current floor */ }

function RegionPage({ id }: { readonly id: RegionId }) {
  const search = useFeatureSearch(id);
  const visible = useVisibleFeatures(id);
  const { search: url } = useRegionSearch();
  const floors = useFloorChoice(url.sel);
  return <RegionView search={search} visible={visible} floors={floors} />;
}
```

The same goes for components and helpers: split props that span unrelated domains, return only
what this unit owns, and group fields into an object only when they are one concept.

**Smells:** callers pass values they never read, most callers destructure a small subset, inputs
cluster into named groups, unrelated features keep editing the same signature.

Pairs with `structure-single-responsibility` (files and ownership). This rule uses API width as
the signal to split.
