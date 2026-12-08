---
title: Import Leaf Modules of Large Libraries
impact: HIGH
impactDescription: fewer modules to parse in development and to analyse at build
tags: bundle, imports, tree-shaking, barrel-files
---

## Import Leaf Modules of Large Libraries

A barrel file re-exports many modules (`export * from "./x"`). Importing one name from a large
library's barrel makes the dev server load, and the bundler analyse, everything it re-exports.
Import the module that defines what you use when the library offers one with types.

**Incorrect (the `ol` package entry re-exports the main classes):**

```ts
import { Map, View } from "ol";
```

**Correct (one module per class, the form the plans and `docs/stack.md` use):**

```ts
import OlMap from "ol/Map"; // renamed so it does not shadow the global Map
import View from "ol/View";
import Cluster from "ol/source/Cluster";
```

In this project:

- OpenLayers: always the leaf module, as above. Package imports carry no extension; relative
  imports carry `.ts` or `.tsx` (`import/extensions` in `.oxlintrc.json`).
- Effect: import as the plans do (`Schema` from `effect`; `Atom`, `AsyncResult`, `AtomRegistry`
  from `effect/reactivity`; hooks from `@effect/atom-react`).
- Inside `src/`, import the module that defines a thing. A re-export file adds a layer the bundler
  still has to parse.
- Before adding a library, check what its entry costs. The decisions in `docs/stack.md` record a
  gzipped size for each one chosen. Check also that a deep import path ships types: under `strict`
  an untyped path is an error, and `as` is not allowed to paper over it.

Next.js's `optimizePackageImports` from Vercel's version of this rule does not apply: this is a
Vite app.
