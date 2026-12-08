---
title: Load a Module Only When Its Feature Is On
impact: HIGH
impactDescription: code for a feature that is off never downloads
tags: bundle, conditional-loading, lazy-loading
---

## Load a Module Only When Its Feature Is On

Code that only a feature uses loads when the feature is turned on. `lazy()` starts the download
the first time the lazy component renders, so render it only while the feature is on.

**Incorrect (the panel and its dependencies ship whether or not it opens):**

```tsx
import { SaveSyncPanel } from "./SaveSyncPanel.tsx";

function SaveSync({ open }: { readonly open: boolean }) {
  return open ? <SaveSyncPanel /> : null;
}
```

**Correct (downloaded the first time the panel opens):**

```tsx
import { lazy, Suspense } from "react";

const SaveSyncPanel = lazy(() =>
  import("./SaveSyncPanel.tsx").then((m) => ({ default: m.SaveSyncPanel })),
);

function SaveSync({ open }: { readonly open: boolean }) {
  if (!open) return null;
  return (
    <Suspense fallback={<PanelSkeleton />}>
      <SaveSyncPanel />
    </Suspense>
  );
}
```

Do not load modules from an Effect that sets state when it resolves (Vercel's example): the lazy
component does the same without an Effect, and `react/set-state-in-effect` is an error here.

Large data is not a module. Manifests, features and strings are static files loaded by the data
service (`client-data-through-atoms`), never `import`ed into the bundle.

No `typeof window` checks: there is no server render.

**Third-party SDKs (merged from `bundle-defer-third-party`):** no analytics, logging or
error-tracking SDK is in the stack (`docs/stack.md`). If one is added, keep it out of modules that
every screen imports and start it with `import()` after the first render, from one module.
