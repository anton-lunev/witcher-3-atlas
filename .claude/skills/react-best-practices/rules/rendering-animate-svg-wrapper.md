---
title: Animate the Wrapper, Not the SVG Element
impact: LOW
impactDescription: lets the browser use compositor animation
tags: rendering, svg, css, animation
---

## Animate the Wrapper, Not the SVG Element

Many browsers do not hardware-accelerate CSS animations on SVG elements. Wrap the SVG in an HTML
element and animate the wrapper.

**Incorrect (animating the SVG itself):**

```tsx
function Spinner() {
  return (
    <svg className="spin" width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" fill="none" />
    </svg>
  );
}
```

**Correct (animating the wrapper):**

```tsx
function Spinner() {
  return (
    <span className="spin" aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24">
        <circle cx="12" cy="12" r="10" stroke="currentColor" fill="none" />
      </svg>
    </span>
  );
}
```

This applies to `transform`, `opacity`, `translate`, `scale` and `rotate` animations and
transitions. Give the wrapper `display: inline-block` (or block) so transforms apply. Respect
`prefers-reduced-motion` in the `spin` rule.

This is about SVG in the DOM; OpenLayers draws features and icons on a canvas.
