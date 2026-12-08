---
title: Use useRef for Transient Values
impact: MEDIUM
impactDescription: avoids a render on every high-frequency update
tags: rerender, useRef, pointer, map
---

## Use useRef for Transient Values

When a value changes often and nothing needs to re-render for it (pointer position, a drag delta,
a timer id, a transient flag), keep it in a ref, not state. Updating a ref does not render. Read
and write refs in event handlers and Effects, never during render (`react/refs`).

**Incorrect (renders on every mouse move):**

```tsx
function Tracker() {
  const [lastX, setLastX] = useState(0);

  useEffect(() => {
    const onMove = (event: MouseEvent) => setLastX(event.clientX);
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  return <div className="fixed top-0 size-2 bg-black" style={{ left: lastX }} />;
}
```

**Correct (no render; the DOM node is moved directly):**

```tsx
function Tracker() {
  const lastXRef = useRef(0);
  const dotRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onMove = (event: MouseEvent) => {
      lastXRef.current = event.clientX;
      const node = dotRef.current;
      if (node) node.style.transform = `translateX(${event.clientX}px)`;
    };
    window.addEventListener("mousemove", onMove);
    return () => window.removeEventListener("mousemove", onMove);
  }, []);

  return <div ref={dotRef} className="fixed top-0 left-0 size-2 bg-black" />;
}
```

On the map, the pointer comes from OpenLayers' own events (`pointermove` on the map). Keep hover
coordinates in a ref or an OpenLayers overlay, and put into React state only what the UI shows,
such as the hovered feature's id once it changes.
