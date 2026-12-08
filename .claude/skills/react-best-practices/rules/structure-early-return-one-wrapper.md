---
title: Branch the Body, Keep One Wrapper
impact: MEDIUM
impactDescription: ternaries bury layout; a shell copied into every return drifts
tags: structure, rendering, control-flow, atoms
---

## Branch the Body, Keep One Wrapper

For mutually exclusive states (loading, failed, empty, ready), pick the view with early returns,
but write the layout shell once. Do not ternary the whole tree, and do not paste `<Panel>` into
every branch.

**Incorrect (ternary inside the shell):**

```tsx
return <Panel>{isLoading ? <ListSkeleton /> : failed ? <LoadError /> : <FeatureList features={features} />}</Panel>;
```

**Incorrect (shell copied on every return):**

```tsx
if (isLoading) return <Panel><ListSkeleton /></Panel>;
if (failed) return <Panel><LoadError /></Panel>;
return <Panel><FeatureList features={features} /></Panel>;
```

**Correct (shell once; the body reads the atom and branches):**

```tsx
function FeatureListBody({ regionId }: { readonly regionId: RegionId }) {
  const result = useAtomValue(featuresAtom(regionId));

  if (failureOf(result) !== undefined) return <LoadError />;
  if (!AsyncResult.isSuccess(result)) return <ListSkeleton />;
  if (result.value.features.length === 0) return <EmptyList />;
  return <FeatureList features={result.value.features} />;
}

function FeaturePanel({ regionId }: { readonly regionId: RegionId }) {
  return (
    <Panel>
      <FeatureListBody regionId={regionId} />
    </Panel>
  );
}
```

`featuresAtom`, `failureOf` and the `AsyncResult` reads are the forms Plan 03 specifies for
`src/data/atlas-data.ts` (planned). Read the atom in the component that branches on its result. Do
not pass the whole `AsyncResult` down so a child can rediscover loading and failure. If a parent
must read because siblings share the data, that parent branches, then passes ready data down.

Hooks run before any `return`, so a body that needs `useTranslation` calls it before its first
early return.

**Not this rule:** regions that coexist (the map and a side panel). Do not put one skeleton over
both; each owns its loading state (`client-parallel-loads`).

**Smell:** `return a ? b : c ? d : e`, or the same `Panel` repeated across returns.
