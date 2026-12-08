---
title: Use Transitions for Non-Urgent Updates
impact: MEDIUM
impactDescription: keeps the UI responsive during frequent updates
tags: rerender, transitions, startTransition
---

## Use Transitions for Non-Urgent Updates

Mark frequent, non-urgent state updates as transitions so urgent ones (typing, pointer feedback)
are not blocked behind them.

**Incorrect (every scroll event renders urgently):**

```tsx
function ScrollTracker() {
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    const handler = () => setScrollY(window.scrollY);
    window.addEventListener("scroll", handler, { passive: true });
    return () => window.removeEventListener("scroll", handler);
  }, []);
  // …
}
```

**Correct (non-blocking updates):**

```tsx
import { startTransition } from "react";

function ScrollTracker() {
  const [scrollY, setScrollY] = useState(0);
  useEffect(() => {
    const handler = () => {
      startTransition(() => setScrollY(window.scrollY));
    };
    window.addEventListener("scroll", handler, { passive: true });
    return () => window.removeEventListener("scroll", handler);
  }, []);
  // …
}
```

If the value does not need to be rendered at all, keep it in a ref instead
(`rerender-use-ref-transient-values`).
