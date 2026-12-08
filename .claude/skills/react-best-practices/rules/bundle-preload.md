---
title: Preload on User Intent
impact: MEDIUM
impactDescription: hides the download behind the pointer's travel time
tags: bundle, preload, user-intent, hover
---

## Preload on User Intent

Start the download of a lazy chunk when the user shows intent (hover, focus), so it is ready by
the click.

```tsx
const loadHelpDialog = () => import("./HelpDialog.tsx");
const HelpDialog = lazy(() => loadHelpDialog().then((m) => ({ default: m.HelpDialog })));

function HelpButton({ onOpen }: { readonly onOpen: () => void }) {
  const { t } = useTranslation();
  const preload = () => {
    void loadHelpDialog();
  };
  return (
    <button type="button" onMouseEnter={preload} onFocus={preload} onClick={onOpen}>
      {t("help.open")}
    </button>
  );
}
```

`lazy()` and the preload call the same `import()`, and the browser loads a module once, so the
preload warms the chunk the lazy component will render. `void` marks the promise as deliberately
not awaited (`typescript/no-floating-promises` is an error).

No `typeof window` checks: there is no server render. Vercel's second example preloads from an
Effect when a flag turns on; render the lazy component under the flag instead
(`bundle-conditional`).
