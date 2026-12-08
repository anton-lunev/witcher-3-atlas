# React Patterns

Typed examples for the basics `SKILL.md` summarises: when an Effect is wrong, how to write one
that is right, refs, custom hooks, context and component shape. Read this before writing a new
component. Names are illustrative unless a file path is given.

**No fetching in Effects.** Data comes from atoms and the `AtlasData` service
(`rules/client-data-through-atoms.md`). The Effects below are the legitimate kind: subscriptions,
the DOM, and OpenLayers objects.

## Effects that should not exist

The project's lint reports most of these as errors (`react/no-deriving-state-in-effects`,
`react/set-state-in-effect`).

### Derived values: calculate during render

```tsx
// Bad
const [label, setLabel] = useState("");
useEffect(() => {
  setLabel(`${regionName} · ${count}`);
}, [regionName, count]);

// Good
const label = t("region.summary", { region: regionName, count });
```

### Expensive derived values: still calculate during render

The React Compiler caches the result; no `useMemo` (`rules/rerender-no-manual-memo.md`). If a
profile shows a slow calculation, see `rules/rerender-use-deferred-value.md`.

```tsx
const visible = features.filter((feature) => !hidden.has(feature.category));
```

### Resetting state when an id changes: use `key`

```tsx
// Bad
function NotePanel({ featureId }: { featureId: FeatureId }) {
  const [draft, setDraft] = useState("");
  useEffect(() => {
    setDraft("");
  }, [featureId]);
  // ...
}

// Good: the parent keys the panel, so its state starts fresh for each feature
<NotePanel key={featureId} featureId={featureId} />
```

### Logic caused by a user action: put it in the handler

```tsx
// Bad: runs whenever `selected` changes, for any reason
useEffect(() => {
  if (selected !== undefined) announce(t("feature.selected", { name: selected.name }));
}, [selected]);

// Good
function select(feature: FeatureRow) {
  setSearch({ sel: feature.id });
  announce(t("feature.selected", { name: feature.name }));
}
```

### Telling the parent: call it in the same handler, or lift the state

```tsx
// Bad
function Toggle({ onChange }: { onChange: (on: boolean) => void }) {
  const [on, setOn] = useState(false);
  useEffect(() => {
    onChange(on);
  }, [on, onChange]);
  // ...
}

// Best: the parent owns the value
function Toggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return <Switch checked={on} onCheckedChange={onChange} />;
}
```

### Chains of Effects: one handler updates everything

An Effect that sets state which triggers another Effect renders once per link. Compute what can be
derived, and make all the changes in the event handler that started them.

## Effects that should exist

### Synchronise with OpenLayers, and clean up

An overlay adds its layer to the map in an Effect and removes it in the cleanup. Write the cleanup
with braces: `removeLayer` returns the removed layer, and an Effect cleanup must return nothing.

```tsx
function PinLayer({ source }: { source: VectorSource }) {
  const map = useMap();
  useEffect(() => {
    const layer = new VectorLayer({ source });
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map, source]);
  return null;
}
```

`useMap()` is `use(MapContext)` and throws outside `AtlasMap` (`src/map/MapContext.ts`, planned,
Plan 03). Import OpenLayers classes from leaf modules (`ol/layer/Vector`, `ol/source/Vector`), not
the `ol` barrel (`rules/bundle-barrel-imports.md`).

### Never silence the dependency lint

```tsx
// Bad
useEffect(() => {
  const id = setInterval(() => setCount(count + step), 1000);
  return () => clearInterval(id);
  // oxlint-disable-next-line react/exhaustive-deps
}, []);

// Good: an updater removes `count`, and `step` is a real dependency
useEffect(() => {
  const id = setInterval(() => setCount((c) => c + step), 1000);
  return () => clearInterval(id);
}, [step]);
```

The project reports unused disable comments as errors, and a disable comment needs a stated reason
in review.

### Objects used only by the Effect: create them inside it

```tsx
// Bad: a new options object every render re-runs the Effect
const options = { padding: [40, 40, 40, 40] };
useEffect(() => {
  map.getView().fit(extent, options);
}, [map, extent, options]);

// Good
useEffect(() => {
  map.getView().fit(extent, { padding: [40, 40, 40, 40] });
}, [map, extent]);
```

### Non-reactive values inside an Effect: `useEffectEvent`

```tsx
function useAnnounceMoves(label: string) {
  const map = useMap();
  const onMoveEnd = useEffectEvent(() => {
    announce(label);
  });
  useEffect(() => {
    const key = map.on("moveend", () => onMoveEnd());
    return () => {
      unByKey(key);
    };
  }, [map]);
}
```

Changing `label` does not resubscribe. Details in `rules/advanced-event-handler-refs.md` and
`rules/advanced-effect-event-deps.md`.

### StrictMode's double run is a test

`src/main.tsx` renders in `<StrictMode>`, so in development every Effect runs setup, cleanup,
setup. If that breaks something, the cleanup is wrong; fix it rather than adding a "did run" ref.
One-time app setup goes in the entry module (`rules/advanced-init-once.md`).

## Refs

- A ref holds values that do not affect what renders: a timer id, an OpenLayers object, the
  previous pointer position (`rules/rerender-use-ref-transient-values.md`).
- Never read or write `ref.current` during render (`react/refs` is an error); only in handlers and
  Effects.

```tsx
const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

function scheduleHide() {
  clearTimeout(timer.current);
  timer.current = setTimeout(hide, 1000);
}
```

### Ref callbacks for lists, with cleanup

In React 19 a ref callback can return a cleanup, which runs when the element is removed. The
parameter's type still includes `null`, hence the guard.

```tsx
const rows = useRef(new Map<FeatureId, HTMLLIElement>());

{features.map((feature) => (
  <li
    key={feature.id}
    ref={(node) => {
      if (node === null) return;
      rows.current.set(feature.id, node);
      return () => {
        rows.current.delete(feature.id);
      };
    }}
  >
    <FeatureTitle feature={feature} />
  </li>
))}
```

### Expose a narrow handle: `ref` as a prop and `useImperativeHandle`

In React 19, function components take `ref` as a prop; no `forwardRef`.

```tsx
type SearchFieldHandle = { focus(): void };

function SearchField({ ref }: { ref?: Ref<SearchFieldHandle> }) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({
    focus() {
      input.current?.focus();
    },
  }));
  return <input ref={input} type="search" aria-label={t("search.label")} />;
}
```

## Custom hooks

- Hooks share logic, not state: two calls to `usePageVisible()` are two subscriptions to one
  source. Shared state lives in the URL or in atoms.
- Name a function `useX` only if it calls hooks. A pure helper is `getX` or a plain name.
- No lifecycle wrappers such as `useMount(fn)`: they hide dependencies from the lint. Write the
  `useEffect` with its real dependencies.

## Context

React 19 renders a context directly as its provider, and `use` reads it (also after an early
return, unlike `useContext`):

```tsx
<MapContext value={map}>{children}</MapContext>
```

```ts
export function useMap(): OlMap {
  const map = use(MapContext);
  if (map === null) throw new Error("useMap must be used inside AtlasMap");
  return map;
}
```

(The error text is a developer message, not user-visible text.)

Context is for values that change rarely and that a whole subtree needs: the map, the atom
registry. App state that changes is in the URL or in atoms, not in a context value.

## Component shape

### Controlled when a parent needs the value

```tsx
function SearchField({ query, onQueryChange }: { query: string; onQueryChange: (next: string) => void }) {
  return (
    <input
      type="search"
      aria-label={t("search.label")}
      value={query}
      onChange={(event) => onQueryChange(event.target.value)}
    />
  );
}
```

### Composition over prop drilling

Pass a rendered element (`header={<RegionTitle regionId={regionId} />}`) instead of threading
data through components that do not use it. For compound components, explicit variants and
`children` over render props, see the `vercel-composition-patterns` skill (its examples are React
Native; the compiler note in `AGENTS.md` applies).

### `flushSync` to read the DOM right after an update

```tsx
import { flushSync } from "react-dom";

function addRow(row: Row) {
  flushSync(() => {
    setRows((current) => [...current, row]);
  });
  list.current?.lastElementChild?.scrollIntoView({ block: "nearest" });
}
```

Rare: it forces a synchronous render. Prefer a ref callback or an Effect where those work.
