---
title: CSS content-visibility for Long Lists
impact: HIGH
impactDescription: skips layout and paint of off-screen rows
tags: rendering, css, content-visibility, long-lists
---

## CSS content-visibility for Long Lists

Give the rows of a long list `content-visibility: auto`, so the browser skips layout and paint for
rows outside the viewport. Pair it with `contain-intrinsic-size`, so the scrollbar stays stable.

```css
.feature-row {
  content-visibility: auto;
  contain-intrinsic-size: auto 48px;
}
```

```tsx
function FeatureList({ features }: { features: ReadonlyArray<FeatureRow> }) {
  return (
    <ul className="feature-list">
      {features.map((feature) => (
        <li key={feature.id} className="feature-row">
          <FeatureTitle feature={feature} />
        </li>
      ))}
    </ul>
  );
}
```

Candidates here are lists with hundreds or thousands of rows, such as a region's full feature list
or the coverage report. It does not help a list of ten results (search shows 10). The browser still
builds the DOM for every row; when that is the cost, a virtualised list is the next step, and that
needs a measured reason. Vercel's "10× faster" figure is its own; measure here.

The names are illustrative.
