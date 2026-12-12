import { useHotkeys } from "@tanstack/react-hotkeys";
import { shortcuts, type ShortcutId } from "./registry.ts";

export function MapShortcuts(props: {
  readonly handlers: Readonly<Record<ShortcutId, (() => void) | undefined>>;
}): null {
  useHotkeys(
    shortcuts.map((shortcut) => ({
      hotkey: shortcut.hotkey,
      callback: (event) => {
        if (shortcut.id !== "close" || !event.repeat) props.handlers[shortcut.id]?.();
      },
      options: { enabled: props.handlers[shortcut.id] !== undefined, meta: { name: shortcut.id } },
    })),
  );
  return null;
}
