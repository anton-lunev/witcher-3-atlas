---
title: Passive Listeners for Scroll, Wheel and Touch
impact: MEDIUM
impactDescription: removes scroll delay caused by listeners
tags: client, event-listeners, scrolling, wheel, touch
---

## Passive Listeners for Scroll, Wheel and Touch

A `wheel`, `touchstart` or `touchmove` listener that is not passive makes the browser wait for it
before scrolling, in case it calls `preventDefault()`. A listener that only reads the event (a
panel that tracks its scroll position, a list that loads more rows) passes `{ passive: true }`.

**Incorrect:**

```tsx
useEffect(() => {
  const panel = panelRef.current;
  if (panel === null) return;
  const onWheel = (event: WheelEvent) => {
    lastDeltaRef.current = event.deltaY;
  };
  panel.addEventListener("wheel", onWheel);
  return () => panel.removeEventListener("wheel", onWheel);
}, []);
```

**Correct:**

```tsx
useEffect(() => {
  const panel = panelRef.current;
  if (panel === null) return;
  const onWheel = (event: WheelEvent) => {
    lastDeltaRef.current = event.deltaY;
  };
  panel.addEventListener("wheel", onWheel, { passive: true });
  return () => panel.removeEventListener("wheel", onWheel);
}, []);
```

**Not passive** when the listener must call `preventDefault()`: a custom gesture or zoom, such as
a wheel listener on the map element that stops the page from scrolling. A passive listener's
`preventDefault()` is ignored. OpenLayers registers its own wheel and pointer listeners on the map
viewport; do not add a second set for the same gesture, use its interactions.

Prefer the React prop (`onScroll`) or CSS (`overscroll-behavior`, `touch-action`) when they do the
job; an `addEventListener` in an Effect is for options React does not expose, such as `passive`.
