import type { i18n as I18n } from "i18next";
import type { StringsFile } from "../data/schema.ts";
import { defaultNS } from "./settings.ts";

// The game's own text for the keys the extract verified (locales plan, D8). A strings file's other
// texts never reach the interface, even under a mapped ID, and an ID it lacks keeps the draft.
export function gameUiTexts(file: StringsFile): Array<readonly [string, string]> {
  return Object.entries(file.gameUi ?? {}).flatMap(([key, id]) => {
    const text = file.strings[id];
    return text === undefined || text === "" ? [] : [[key, text] as const];
  });
}

// Only after the locale's catalogue has loaded: a bundle that exists before stops
// i18next-resources-to-backend from fetching it, and every other key falls back to English.
export function overlayGameUi(i18n: I18n, lng: string, file: StringsFile): void {
  for (const [key, text] of gameUiTexts(file)) {
    i18n.addResource(lng, defaultNS, key, text, { silent: true });
  }
}
