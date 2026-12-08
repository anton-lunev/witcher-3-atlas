---
title: Latest Handlers Without Resubscribing
impact: LOW
impactDescription: stable subscriptions, no stale closures
tags: advanced, hooks, useEffectEvent, refs, event-handlers
---

## Latest Handlers Without Resubscribing

An Effect that subscribes to something (an OpenLayers event, a timer) should not tear the
subscription down because a callback prop changed identity. Read the latest callback instead.

**Incorrect (resubscribes whenever the parent passes a new function):**

```tsx
function useMoveEnd(onMoveEnd: () => void) {
  const map = useMap();
  useEffect(() => {
    const key = map.on("moveend", onMoveEnd);
    return () => {
      unByKey(key);
    };
  }, [map, onMoveEnd]);
}
```

**Correct (an Effect calls the latest handler through `useEffectEvent`):**

```tsx
import { unByKey } from "ol/Observable";
import { useEffect, useEffectEvent } from "react";
import { useMap } from "../map/MapContext.ts";

function useMoveEnd(onMoveEnd: () => void) {
  const map = useMap();
  const handleMoveEnd = useEffectEvent(onMoveEnd);
  useEffect(() => {
    const key = map.on("moveend", () => handleMoveEnd());
    return () => {
      unByKey(key);
    };
  }, [map]);
}
```

What `useEffectEvent` does in `react-dom` 19.3.1 (read in its source): it returns a new wrapper
on every render, every wrapper calls the handler from the latest committed render, and calling it
during render throws. So: call it only from Effects and from subscriptions they create, never from
render or as an `onClick`, and keep it out of dependency arrays (`advanced-effect-event-deps`).
It is not `useCallback`.

**Outside Effects** (a debounced handler called from `onChange`), keep the latest value in a ref,
updated in a layout Effect, and read it only in handlers and Effects, never during render:

```tsx
export function useLatest<T>(value: T): { readonly current: T } {
  const latest = useRef(value);
  useLayoutEffect(() => {
    latest.current = value;
  });
  return latest;
}

function useDebouncedSave(save: (text: string) => void) {
  const latestSave = useLatest(save);
  const [debounced] = useState(() => debounce((text: string) => latestSave.current(text), 500));
  return debounced;
}
```

The debounced function is created once with a lazy `useState` initialiser, not `useMemo`
(`rerender-no-manual-memo`). `debounce` stands for your own helper; adding a library for it needs
the usual dependency review.

**Moving focus after the change that asks for it has rendered:**

```tsx
export function useFocusRequest(): (focus: () => void) => void {
  const pending = useRef<(() => void) | null>(null);
  const [asked, setAsked] = useState(0);
  useEffect(() => {
    const focus = pending.current;
    pending.current = null;
    focus?.();
  }, [asked]);
  return (focus: () => void) => {
    pending.current = focus;
    setAsked((n) => n + 1);
  };
}
```

No `useCallback` around the returned function: the compiler handles it. These hooks do not exist
in the repository yet; put them in one shared module when the first caller needs them.

**Not needed for shortcuts:** TanStack Hotkeys calls the latest callback you pass
(`client-hotkey-or-onkeydown`).

The three hook examples above pass the project's React lint rules (checked with the rules from
`.oxlintrc.json`). `useMap` and `src/map/MapContext.ts` are planned (Plan 03).
