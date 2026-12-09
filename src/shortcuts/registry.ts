import type { HotkeyChord } from "@tanstack/react-hotkeys";
import type { TFunction } from "i18next";

export const shortcuts = [
  { id: "search", hotkey: "/", label: (t) => t("shortcuts.search") },
  { id: "searchPalette", hotkey: "Mod+K", label: (t) => t("shortcuts.searchPalette") },
  { id: "close", hotkey: "Escape", label: (t) => t("shortcuts.close") },
  { id: "layer", hotkey: "L", label: (t) => t("shortcuts.layer") },
  { id: "filters", hotkey: "F", label: (t) => t("shortcuts.filters") },
  { id: "floorDown", hotkey: "[", label: (t) => t("shortcuts.floorDown") },
  { id: "floorUp", hotkey: "]", label: (t) => t("shortcuts.floorUp") },
  { id: "help", hotkey: "?", label: (t) => t("shortcuts.help") },
  { id: "quests", hotkey: "Q", label: (t) => t("shortcuts.quests") },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly hotkey: HotkeyChord;
  readonly label: (t: TFunction) => string;
}>;

export type ShortcutId = (typeof shortcuts)[number]["id"];
