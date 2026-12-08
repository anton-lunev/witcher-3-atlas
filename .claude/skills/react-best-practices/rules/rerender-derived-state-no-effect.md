---
title: Calculate Derived State During Rendering
impact: MEDIUM
impactDescription: avoids redundant renders and state drift
tags: rerender, derived-state, useEffect, state
---

## Calculate Derived State During Rendering

If a value can be computed from current props, state, URL search params or atom values, do not
store it in state or update it in an Effect. Derive it during render to avoid extra renders and
state drift. Do not set state in an Effect in response to a prop change; derive the value, or reset
the component with a `key` (`react-patterns.md`).

The lint rules `react/no-deriving-state-in-effects` and `react/set-state-in-effect` report the
incorrect form below as an error.

**Incorrect (redundant state and Effect):**

```tsx
function Form() {
  const [firstName, setFirstName] = useState("First");
  const [lastName, setLastName] = useState("Last");
  const [fullName, setFullName] = useState("");

  useEffect(() => {
    setFullName(firstName + " " + lastName);
  }, [firstName, lastName]);

  return <p>{fullName}</p>;
}
```

**Correct (derive during render):**

```tsx
function Form() {
  const [firstName, setFirstName] = useState("First");
  const [lastName, setLastName] = useState("Last");
  const fullName = firstName + " " + lastName;

  return <p>{fullName}</p>;
}
```

The same holds for the URL and atoms: the visible features are the loaded features minus the
hidden categories from `filtersAtom`, computed in render, not copied into state when either
changes. If the derivation is expensive, still compute it in render; the compiler memoizes
(`rerender-no-manual-memo`).

Reference: [You Might Not Need an Effect](https://react.dev/learn/you-might-not-need-an-effect)
