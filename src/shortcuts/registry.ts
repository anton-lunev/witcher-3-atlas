import type { HotkeyChord } from "@tanstack/react-hotkeys";
import type { TFunction } from "i18next";

export const shortcuts = [
  {
    id: "search",
    hotkey: "/",
    label: (t) => t("shortcuts.search"),
    hint: (t) => t("shortcuts.hints.search"),
  },
  {
    id: "searchPalette",
    hotkey: "Mod+K",
    label: (t) => t("shortcuts.searchPalette"),
    hint: (t) => t("shortcuts.hints.search"),
  },
  {
    id: "close",
    hotkey: "Escape",
    label: (t) => t("shortcuts.close"),
    hint: (t) => t("shortcuts.hints.close"),
  },
  {
    id: "layer",
    hotkey: "L",
    label: (t) => t("shortcuts.layer"),
    hint: (t) => t("shortcuts.hints.layer"),
  },
  {
    id: "filters",
    hotkey: "F",
    label: (t) => t("shortcuts.filters"),
    hint: (t) => t("shortcuts.hints.filters"),
  },
  {
    id: "floorDown",
    hotkey: "[",
    label: (t) => t("shortcuts.floorDown"),
    hint: (t) => t("shortcuts.floorDown"),
  },
  {
    id: "floorUp",
    hotkey: "]",
    label: (t) => t("shortcuts.floorUp"),
    hint: (t) => t("shortcuts.floorUp"),
  },
  {
    id: "help",
    hotkey: "?",
    label: (t) => t("shortcuts.help"),
    hint: (t) => t("shortcuts.hints.help"),
  },
  {
    id: "quests",
    hotkey: "Q",
    label: (t) => t("shortcuts.quests"),
    hint: (t) => t("shortcuts.hints.quests"),
  },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly hotkey: HotkeyChord;
  readonly label: (t: TFunction) => string;
  readonly hint: (t: TFunction) => string;
}>;

export type ShortcutId = (typeof shortcuts)[number]["id"];
