---
title: Reduce SVG Coordinate Precision
impact: LOW
impactDescription: smaller files
tags: rendering, svg, optimization
---

## Reduce SVG Coordinate Precision

Hand-exported SVGs often carry six decimals where one is enough at the drawn size. The right
precision depends on the `viewBox`; check the result visually.

**Incorrect (excessive precision):**

```svg
<path d="M 10.293847 20.847362 L 30.938472 40.192837" />
```

**Correct (one decimal):**

```svg
<path d="M 10.3 20.8 L 30.9 40.2" />
```

**Tooling:** both sources say to run `npx svgo …`. Do not: `npx` downloads and runs code. If the
project needs an SVG optimiser, add it as a pinned devDependency through the normal dependency
review (`docs/stack.md`) and run it with `pnpm exec`. No SVG optimiser is a dependency today.
