---
title: Page Shortcuts in the Registry; the Focused Element Owns Its Keys
impact: HIGH
impactDescription: each key is handled once, by the right layer
tags: client, keyboard, shortcuts, accessibility, tanstack-hotkeys
---

## Page Shortcuts in the Registry; the Focused Element Owns Its Keys

A key bound in the wrong layer breaks typing, widget navigation or input-method composition. Ask
whose key it is.

**A page command** does the same thing wherever focus is on the page (`/` or `Mod+K` focuses
search, `?` opens the shortcut list). It is a TanStack Hotkeys shortcut, declared once in the typed
registry and registered once (`docs/stack.md`, Keyboard shortcuts; planned files
`src/shortcuts/registry.ts` and `src/shortcuts/MapShortcuts.tsx`):

```ts
// src/shortcuts/registry.ts (planned): the form prototyped for docs/stack.md
import type { HotkeyChord } from "@tanstack/react-hotkeys";

export const shortcuts = [
  { id: "search", hotkey: "/" },
  { id: "help", hotkey: "?" },
  { id: "close", hotkey: "Escape" },
] as const satisfies ReadonlyArray<{ readonly id: string; readonly hotkey: HotkeyChord }>;

export type ShortcutId = (typeof shortcuts)[number]["id"];
```

```tsx
// Registers every entry in one hook call; the handlers come from the page.
useHotkeys(
  shortcuts.map((shortcut) => ({
    hotkey: shortcut.hotkey,
    callback: () => handlers[shortcut.id](),
    options: { meta: { name: shortcut.id } },
  })),
);
```

- Add a shortcut by adding a registry entry, never with a separate `useHotkey` elsewhere: two
  registrations of one key both fire, and the only signal is a development warning.
- Write the string form (`"Mod+K"`, `"?"`, `"L"`): TypeScript checks it against `HotkeyChord`.
  `Mod` is Cmd on macOS and Control elsewhere. Write symbols directly, never `"Shift+/"`.
- Turn a shortcut off with `enabled`, not an early return in the callback: an enabled shortcut
  keeps claiming its key. Under `exactOptionalPropertyTypes`, pass a `boolean`, not
  `boolean | undefined`.
- Labels come from the same entry: `useFormatForDisplay` for the visible label, `useFormatForAria`
  for `aria-keyshortcuts` (it returns `undefined` until the shortcut is registered). Never a
  hard-coded ⌘ or Ctrl, nor a check for a Mac. The visible name is a catalog key (`t(...)`).
- No `useCallback` around handlers: the hook calls the latest callback.
- Single-key shortcuts are user-switchable (WCAG 2.1.4) through
  `<HotkeysProvider suspendCharacterKeys>`, driven by a preference.

**A key whose meaning depends on the focused element belongs to that element:** Enter to submit
or Escape to clear a field, arrows and Home/End in a list, menu or radio group, Enter and Space on
a custom `role="button"`. Handle it in that element's `onKeyDown`, or leave it to the component
that renders the widget (a shadcn component, the native `<dialog>`). OpenLayers keeps its own
arrow, `+` and `-` keys while the map has focus; the registry uses none of them.

What the library does by default (`docs/stack.md`):

- Single keys and Shift or Alt combinations do not fire while focus is in a text input, textarea,
  select, `role="textbox"`, `role="searchbox"` or contenteditable. `Mod` chords and `Escape` still
  fire there.
- A match calls `preventDefault()` and `stopPropagation()`.
- A global `Escape` does not fire while a modal `<dialog>`, a popover, or an ARIA dialog or menu
  around the focus is open; the dialog closes itself. **Never register `Escape` with the dialog as
  its `target`:** it then fires and, because of `preventDefault()`, keeps the dialog open.
- Calling `preventDefault()` in your own handler does not stop a shortcut on the same key, unless
  that shortcut sets `ignoreDefaultPrevented: true`. If a field handles `Escape` and a global
  `Escape` exists, both run by default: decide which owns the key, configure it, and test it.

For manual handlers:

- A text field ignores Enter while an input method is composing:
  `event.nativeEvent.isComposing || event.keyCode === 229`. The archive says Safari sends the
  confirming Enter after `compositionend` with `keyCode` 229; IME composition is not verified in
  this project (`docs/stack.md`).
- A container's Enter or Space handler (a row with `role="button"`) returns when
  `event.target !== event.currentTarget`, so nested controls keep their keys.
- To match a combination inside `onKeyDown`, use `matchesKeyboardEvent(event.nativeEvent, "Mod+Enter")`
  from `@tanstack/react-hotkeys`; pass the native event, not React's.

**Incorrect (an element's key bound on the document):**

```tsx
useEffect(() => {
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key === "Enter") submit();
  };
  document.addEventListener("keydown", onKeyDown);
  return () => document.removeEventListener("keydown", onKeyDown);
}, [submit]);
```

**Correct (the field handles its own key):**

```tsx
<input
  aria-label={t("search.label")}
  onKeyDown={(event) => {
    if (event.nativeEvent.isComposing || event.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      submit();
    }
  }}
/>
```

**Correct (a container handles only its own keys):**

```tsx
<div
  role="button"
  tabIndex={0}
  onClick={open}
  onKeyDown={(event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    if (event.target !== event.currentTarget) return;
    event.preventDefault();
    open();
  }}
>
  {children}
</div>
```

A native `<button>` needs none of this; use one when the content allows it.

API details: the `react-hotkeys` and `hotkeys-core` skills. Their line that runs
`npx @tanstack/intent@latest load` is not followed (`AGENTS.md`, Skills); the
`app-hotkeys` skill covers rebinding, which the atlas does not use.

Reference: [WAI-ARIA APG, Developing a Keyboard Interface](https://www.w3.org/WAI/ARIA/apg/practices/keyboard-interface/)
