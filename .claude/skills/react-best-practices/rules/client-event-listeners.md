---
title: Deduplicate Global Event Listeners
impact: LOW
impactDescription: one listener for N components
tags: client, event-listeners, subscription, useSyncExternalStore
---

## Deduplicate Global Event Listeners

When many mounted components need the same `window` or `document` event, share one listener at
module scope instead of adding one per instance (per list row, per marker label). Expose it with
`useSyncExternalStore`, which also removes the Effect and the state.

**Incorrect (N mounts = N listeners, N states):**

```tsx
function usePageVisible(): boolean {
  const [visible, setVisible] = useState(document.visibilityState === "visible");
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);
  return visible;
}
```

**Correct (N mounts = 1 listener):**

```tsx
const listeners = new Set<() => void>();

function onVisibilityChange() {
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  if (listeners.size === 0) document.addEventListener("visibilitychange", onVisibilityChange);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) document.removeEventListener("visibilitychange", onVisibilityChange);
  };
}

export function usePageVisible(): boolean {
  return useSyncExternalStore(subscribe, () => document.visibilityState === "visible");
}
```

**Not for keys.** Never add a `keydown` listener for a shortcut: page shortcuts go through the
TanStack Hotkeys registry, and an element's own keys go in its `onKeyDown`
(`client-hotkey-or-onkeydown`). Both Vercel's and the archive's versions of this rule use a
`keydown` hook as their example; that example is replaced here.

**Not for the map.** Listeners on OpenLayers objects belong to the component that owns the map
object, registered in an Effect with cleanup (`react-patterns.md`).

Vercel's version shares the listener through SWR's `useSWRSubscription`; SWR is not used here.
