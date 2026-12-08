---
title: One Component or Hook, One Responsibility, One File
impact: HIGH
impactDescription: mixed responsibilities are hard to test and re-render together
tags: structure, single-responsibility, hooks, files
---

## One Component or Hook, One Responsibility, One File

A domain component or hook owns one job. Reading data, filtering, selecting and editing in one
component is a split waiting to happen. A component file exports one component and is named after
it in PascalCase, as the repository does: `About.tsx` exports `About`; the plans add `AtlasMap.tsx`
for `AtlasMap`. A module of plain functions and the hooks over them is one responsibility too (the
planned `src/state/url.ts` holds `parseRegionSearch` and the URL hooks).

**Exempt:** design-system primitives (shadcn components under `src/components/ui/`, planned) and
layout shells. **The plans win:** where a plan's Interfaces block puts several exports in one
file, follow it. `src/routes/Root.tsx` exports `Root`, `Pending` and `NotFound`.

**Incorrect (one page reads, filters, selects and edits):**

```tsx
function RegionPage({ id }: { readonly id: RegionId }) {
  const features = useAtomValue(featuresAtom(id));
  const [query, setQuery] = useState("");
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const visible = AsyncResult.isSuccess(features)
    ? features.value.features.filter((f) => !hidden.has(f.pinType) && f.sourceTag.includes(query))
    : [];
  // …search box, filter checkboxes, feature card, map wiring
}
```

**Correct (the page only wires; each job is a component in its own file):**

```tsx
export function RegionPage({ id }: { readonly id: RegionId }) {
  const { search, setSearch } = useRegionSearch();
  return (
    <>
      <RegionSearchPanel regionId={id} onChoose={(featureId) => setSearch({ sel: featureId })} />
      <FilterPanel regionId={id} />
      <RegionMap regionId={id} selected={search.sel} />
    </>
  );
}
```

The page's one job is wiring. Several focused hooks in a page are fine; a mega-hook that hides the
wiring is not (`structure-narrow-apis`).

**Split when:** unrelated clusters of `useState` or atom reads, `// ---` section comments, or a
name that needs "And".
