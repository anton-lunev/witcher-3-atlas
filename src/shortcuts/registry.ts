import type { HotkeyChord } from "@tanstack/react-hotkeys";
import type { TFunction } from "i18next";

export const shortcuts = [
  {
    id: "search",
    hotkey: "/",
    label: (t) => t("shortcuts.search"),
  },
  {
    id: "searchPalette",
    hotkey: "Mod+K",
    label: (t) => t("shortcuts.searchPalette"),
    // The hint bar shows search once, with the Mod+K cap, so "search" above carries no hint.
    hint: (t) => t("shortcuts.hints.search"),
  },
  {
    id: "close",
    hotkey: "Escape",
    label: (t) => t("shortcuts.close"),
    hint: (t) => t("shortcuts.hints.close"),
  },
  {
    id: "filters",
    hotkey: "F",
    label: (t) => t("shortcuts.filters"),
    hint: (t) => t("shortcuts.hints.filters"),
  },
  {
    id: "zoomIn",
    hotkey: "+",
    label: (t) => t("shortcuts.zoomIn"),
  },
  {
    id: "zoomOut",
    hotkey: "-",
    label: (t) => t("shortcuts.zoomOut"),
  },
  {
    id: "nextPin",
    hotkey: "N",
    label: (t) => t("shortcuts.nextPin"),
  },
  {
    id: "previousPin",
    hotkey: "Shift+N",
    label: (t) => t("shortcuts.previousPin"),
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
  {
    id: "markFound",
    hotkey: "M",
    label: (t) => t("progress.shortcut"),
    hint: (t) => t("progress.mark"),
  },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly hotkey: HotkeyChord;
  readonly label: (t: TFunction) => string;
  readonly hint?: (t: TFunction) => string;
}>;

export type ShortcutId = (typeof shortcuts)[number]["id"];

// Keys the map and the search list handle themselves, listed so the shortcut list names every key
// (docs/ui.md §6.12). Each cap is its text, as the library's formatter reads "+" as a separator.
export const otherKeys = [
  { id: "pan", caps: () => ["←", "↑", "↓", "→"], label: (t) => t("shortcuts.pan") },
  {
    id: "goInside",
    caps: (t) => [t("shortcuts.keys.enter")],
    label: (t) => t("shortcuts.goInside"),
  },
  {
    id: "results",
    caps: (t) => ["↑", "↓", t("shortcuts.keys.enter")],
    label: (t) => t("shortcuts.results"),
  },
] as const satisfies ReadonlyArray<{
  readonly id: string;
  readonly caps: (t: TFunction) => ReadonlyArray<string>;
  readonly label: (t: TFunction) => string;
}>;
