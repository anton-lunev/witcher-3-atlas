---
title: Activity for Panels That Toggle Often
impact: MEDIUM
impactDescription: keeps state and DOM across hide and show
tags: rendering, activity, visibility, state-preservation
---

## Activity for Panels That Toggle Often

`<Activity mode="hidden">` hides its children without unmounting them: state and DOM survive, and
showing them again does not rebuild the tree. Use it for a panel the user switches back and forth
whose state is worth keeping, such as a side panel's scroll position or a half-filled filter form.

```tsx
import { Activity } from "react";

function SidePanel({ tab }: { tab: "legend" | "filters" }) {
  return (
    <>
      <Activity mode={tab === "legend" ? "visible" : "hidden"}>
        <Legend />
      </Activity>
      <Activity mode={tab === "filters" ? "visible" : "hidden"}>
        <FilterForm />
      </Activity>
    </>
  );
}
```

- A hidden tree's Effects are cleaned up and set up again when it is shown, and it re-renders at
  low priority. Code that must keep running while hidden does not belong inside it.
- It costs memory for every hidden tree. It is not a default for every conditional; plain
  conditional rendering is the norm (`rendering-conditional-render`).
- Do not wrap the OpenLayers map (`src/map/AtlasMap.tsx`, planned) without a prototype: its
  layers and listeners are added in Effects, so hiding it runs their cleanups. How OpenLayers
  behaves in that state is not verified.
- Atom subscriptions inside a hidden tree are not verified either.

The component names are illustrative. Reference:
[Activity](https://react.dev/reference/react/Activity)
