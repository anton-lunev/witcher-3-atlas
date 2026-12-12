import { useFormatForAria, useFormatForDisplay, type HotkeyChord } from "@tanstack/react-hotkeys";
import { useTranslation } from "react-i18next";
import { shortcuts, type ShortcutId } from "./registry.ts";

export function useShortcutAria(): (ids: ReadonlyArray<ShortcutId>) => string | undefined {
  const formatForAria = useFormatForAria();
  return (ids) => {
    const values = shortcuts
      .filter((shortcut) => ids.includes(shortcut.id))
      .map((shortcut) => formatForAria(shortcut.hotkey))
      .filter((value) => value !== undefined);
    return values.length === 0 ? undefined : values.join(" ");
  };
}

export function useShortcutTooltip(): (label: string, hotkey: HotkeyChord) => string {
  const { t } = useTranslation();
  const available = useFormatForAria();
  const format = useFormatForDisplay();
  return (label, hotkey) =>
    available(hotkey) === undefined
      ? label
      : t("shortcuts.withKey", { label, key: format(hotkey) });
}
