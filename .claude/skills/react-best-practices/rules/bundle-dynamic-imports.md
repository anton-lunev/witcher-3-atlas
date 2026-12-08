---
title: Lazy-Load Heavy Components
impact: CRITICAL
impactDescription: keeps the first chunk to what the map needs
tags: bundle, dynamic-import, code-splitting, react-lazy
---

## Lazy-Load Heavy Components

Load a large component that is not needed on first render with `React.lazy` and a `<Suspense>`
boundary. Vite splits each `import()` into its own chunk.

**Incorrect (the coverage report ships with every page):**

```tsx
import { CoverageReport } from "./CoverageReport.tsx";

export function Coverage() {
  return <CoverageReport />;
}
```

**Correct (one chunk, loaded the first time the page renders):**

```tsx
import { lazy, Suspense } from "react";

const CoverageReport = lazy(() =>
  import("./CoverageReport.tsx").then((m) => ({ default: m.CoverageReport })),
);

export function Coverage() {
  return (
    <Suspense fallback={<ReportSkeleton />}>
      <CoverageReport />
    </Suspense>
  );
}
```

Declare the `lazy()` at module scope, never inside a component: a new component type on every
render remounts it (`rerender-no-inline-components`, enforced by `react/static-components`).

Candidates here: pages other than the map (`/coverage`, `/about`), dialogs, and later the
save-sync interface. The map route's own component is the first screen; do not lazy-load it.

`next/dynamic` from Vercel's version does not exist in this app. TanStack Router has its own
lazy-route API; it is not used or verified in this project, so split inside a route component with
`lazy()`.
