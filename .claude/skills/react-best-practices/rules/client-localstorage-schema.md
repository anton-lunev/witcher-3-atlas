---
title: Stored Preferences Go Through Schema-Checked Atoms
impact: MEDIUM
impactDescription: no unchecked storage reads, no broken state after a format change
tags: client, localStorage, storage, schema, atoms
---

## Stored Preferences Go Through Schema-Checked Atoms

The atlas stores four preferences in `localStorage`: the locale, the last view per region, the
category filters and the revealed spoilers (`docs/stack.md`, Loading and storing data). Each one is an
`Atom.kvs` with its own key and schema in `src/state/preferences.ts` (planned, Plan 04). A
component reads and writes the atom; it never calls `localStorage` or `JSON.parse` itself, and it
never keeps a second copy of the value in state or in a module variable.

**Incorrect (unchecked read, a second source of truth):**

```tsx
function useHiddenCategories(): ReadonlyArray<string> {
  const [hidden] = useState<ReadonlyArray<string>>(() => {
    const raw = localStorage.getItem("hiddenCategories");
    return raw === null ? [] : JSON.parse(raw);
  });
  return hidden;
}
```

`JSON.parse` returns `any`, so nothing checks the stored shape, and the state never sees a change
made elsewhere.

**Correct (the form Plan 04 specifies):**

```ts
// src/state/preferences.ts (planned)
const runtime = Atom.runtime(BrowserKeyValueStore.layerLocalStorage);

export const filtersAtom = Atom.kvs({
  runtime,
  key: "atlas.filters",
  schema: Filters,
  defaultValue: () => DEFAULT_FILTERS,
});
```

```tsx
const [filters, setFilters] = useAtom(filtersAtom);
```

- **Keys** are `atlas.<name>`, one per preference: `atlas.locale`, `atlas.view.<region>`,
  `atlas.filters`, `atlas.spoilers`. Add a key to that list in `docs/stack.md` when you add one.
- **Store the minimum:** ids and flags the UI needs, never a whole decoded object, game data, or
  anything derived. The save-folder handle is not a preference; it lives in IndexedDB behind the
  save-folder service.
- **A stored value that fails the schema reads as the default** (checked for `docs/stack.md`). So
  the archive's version suffix and migration code are not needed, but a careless schema change
  silently resets everyone's preference. Change a schema compatibly: add fields with
  `Schema.optionalKey`, keep stored values wide (`hiddenCategories` is an array of strings, so a
  category id that no longer exists is ignored rather than failing the whole value), and rename a
  key only when a reset is acceptable.
- **Errors:** the archive wraps every `getItem` and `setItem` in `try`/`catch` because they throw
  in some private modes and when the quota is full. Here that is the key-value store's job; what
  `Atom.kvs` does on a failed write is not verified, so test it before relying on it.
- Whether a change in one tab reaches another tab is not verified.

The forms above are the only ones this skill uses. For other atom APIs, read
`node_modules/effect/AGENTS.md` first.
