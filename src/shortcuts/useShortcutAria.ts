import { useFormatForAria } from "@tanstack/react-hotkeys";
import { shortcuts, type ShortcutId } from "./registry.ts";

export function useShortcutAria(): (ids: ReadonlyArray<ShortcutId>) => string | undefined {
  const formatForAria = useFormatForAria();
  return (ids) => {
    const values = shortcuts
      .filter((shortcut) => ids.includes(shortcut.id))
      .flatMap((shortcut) => {
        const value = formatForAria(shortcut.hotkey);
        return value === undefined ? [] : [value];
      });
    return values.length === 0 ? undefined : values.join(" ");
  };
}
