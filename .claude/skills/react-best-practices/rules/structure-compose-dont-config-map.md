---
title: Compose Components, Don't Map Config Objects
impact: MEDIUM
impactDescription: a hand-written config array is an extra shape that hides who owns the data
tags: structure, composition, atoms, jsx
---

## Compose Components, Don't Map Config Objects

When the set of items is fixed in code (toolbar buttons, panel tabs), write one component per item
and compose them in JSX. Do not build a literal array of `{ id, labelKey, count }` and `.map` it
onto a row component; that adds a data shape nobody needed.

**Incorrect (the parent reads every atom and maps a config):**

```tsx
function Toolbar() {
  const { t } = useTranslation();
  const filters = useAtomValue(filtersAtom);
  const spoilers = useAtomValue(spoilersAtom);
  const buttons = [
    { id: "filters", label: t("toolbar.filters"), count: filters.hiddenCategories.length },
    { id: "spoilers", label: t("toolbar.spoilers"), count: spoilers.length },
  ];
  return buttons.map((button) => <ToolbarButton key={button.id} label={button.label} count={button.count} />);
}
```

**Correct (each item reads its own atom):**

```tsx
function FiltersButton() {
  const { t } = useTranslation();
  const filters = useAtomValue(filtersAtom);
  return <ToolbarButton label={t("toolbar.filters")} count={filters.hiddenCategories.length} />;
}

function SpoilersButton() {
  const { t } = useTranslation();
  const spoilers = useAtomValue(spoilersAtom);
  return <ToolbarButton label={t("toolbar.spoilers")} count={spoilers.length} />;
}

function Toolbar() {
  return (
    <>
      <FiltersButton />
      <SpoilersButton />
    </>
  );
}
```

Components that read the same atom share one value, and for the data atoms one request (checked:
two components reading one region caused one request, `docs/stack.md`), so reading where the value
is used costs nothing. `filtersAtom` and `spoilersAtom` are Plan 04's preference atoms in
`src/state/preferences.ts` (planned).

**A list that is data stays data.** Map it when it drives more than one consumer or comes from
the game: the pin categories (`CATEGORIES`, planned in Plan 04), the legend file, and the shortcut
registry, which drives both registration and the help list (`client-hotkey-or-onkeydown`).

**Smell:** `const items = [{ id, label, … }]` typed in source, then `items.map`; adding a feature
means editing the array instead of adding a component.
