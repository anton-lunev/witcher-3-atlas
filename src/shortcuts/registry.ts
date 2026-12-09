import type { HotkeyChord } from "@tanstack/react-hotkeys";

export const shortcuts = [
  { id: "search", hotkey: "/" },
  { id: "searchPalette", hotkey: "Mod+K" },
  { id: "close", hotkey: "Escape" },
  { id: "layer", hotkey: "L" },
  { id: "filters", hotkey: "F" },
  { id: "floorDown", hotkey: "[" },
  { id: "floorUp", hotkey: "]" },
  { id: "help", hotkey: "?" },
  { id: "quests", hotkey: "Q" },
] as const satisfies ReadonlyArray<{ readonly id: string; readonly hotkey: HotkeyChord }>;

export type ShortcutId = (typeof shortcuts)[number]["id"];
