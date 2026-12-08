---
title: Start Independent Loads Together, and Prove It
impact: MEDIUM
impactDescription: a request chain that looks parallel in the code but is not
tags: client, waterfall, atoms, data-fetching, testing
---

## Start Independent Loads Together, and Prove It

Request order is not visible from reading component code. The archive this rule comes from
measured it in TanStack Query: a `useQuery` moved above a suspending read started its request only
after the suspending one finished, because React discards a suspended render and never runs its
effects. This project has neither TanStack Query nor Suspense reads for data, but the two lessons
hold:

1. **A component that waits for one result before rendering the reader of another makes a chain.**
2. **Only a measurement shows the order.**

**Incorrect (the map's manifest starts loading only after the strings arrive):**

```tsx
function RegionPage({ id }: { readonly id: RegionId }) {
  const strings = useAtomValue(stringsAtom(DEFAULT_LOCALE));
  if (!AsyncResult.isSuccess(strings)) return <PageSkeleton />;
  return <RegionBody id={id} strings={strings.value} />; // reads regionAtom(id) inside
}
```

**Correct (each part reads what it shows; both loads start in the same render):**

```tsx
function RegionPage({ id }: { readonly id: RegionId }) {
  return (
    <>
      <RegionHeading id={id} /> {/* reads stringsAtom; shows the id until the name arrives */}
      <RegionMap id={id} /> {/* reads regionAtom */}
    </>
  );
}
```

- **Real dependencies live in the service.** A region manifest needs the entry; features need the
  manifest's paths. Plan 03's service shares one cached request for the entry
  (`Effect.cached`) across its methods. Components do not orchestrate the chain.
- **Do not suspend on data.** `useAtomSuspense` exists in `@effect/atom-react`, but Suspense-based
  reads are not verified in this project (`docs/stack.md`). Do not suspend a whole page on a
  record it needs only for a label.
- **Measure.** In a Browser Mode test, spy on `fetch` (`vi.spyOn(globalThis, "fetch")`, as Plan
  03's planned `tests/data/atlas-data.browser.test.tsx` does) and assert the requests; record
  `performance.now()` in the spy to assert timing, or watch the network panel. A comment claiming
  two loads run in parallel is worth nothing without one of these.
