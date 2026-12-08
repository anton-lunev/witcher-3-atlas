---
title: Prefer Statically Analyzable Import Paths
impact: HIGH
impactDescription: avoids accidental broad chunks and analysis warnings
tags: bundle, vite, rollup, dynamic-import, path
---

## Prefer Statically Analyzable Import Paths

The bundler can only split and include what it can see at build time. If the real path of an
`import()` hides in a variable, it either warns that it cannot analyse the import or has to
include a broad set of files. Write an explicit map of loaders, or literal paths.

**Incorrect (the bundler cannot tell what may be imported):**

```ts
const PANELS = {
  coverage: "./CoveragePanel.tsx",
  saves: "./SaveSyncPanel.tsx",
} as const;

const panel = await import(PANELS[name]);
```

**Correct (an explicit map of allowed modules):**

```ts
const PANELS = {
  coverage: () => import("./CoveragePanel.tsx"),
  saves: () => import("./SaveSyncPanel.tsx"),
} as const;

const panel = await PANELS[name]();
```

The one template-literal import in the repository, in `src/i18n/i18n.ts`
(`` import(`./locales/${lng}/${ns}.json`) ``), keeps a fixed directory, a fixed extension and only
the variable parts in between, so the bundler can list the matching files. Keep any new dynamic
import to that shape or to a loader map.

Vercel's version also covers file-system paths in Next.js server code and output tracing; the
atlas has no server code. The Node tools in `tools/` are not React code and are out of scope here.
