import { Schema } from "effect";
import type { i18n as I18n } from "i18next";
import { StringId, type StringsFile } from "../data/schema.ts";
import gameUi from "./game-ui.json" with { type: "json" };
import { defaultNS } from "./settings.ts";

export type GameUiMap = Readonly<Record<string, number>>;

const toStringId = Schema.decodeSync(StringId);

// The game's own text for the atlas keys it already has (locales plan, D8). A key whose ID the
// strings file lacks keeps the catalogue's line.
export function gameUiTexts(
  strings: StringsFile["strings"],
  map: GameUiMap = gameUi,
): Array<readonly [string, string]> {
  return Object.entries(map).flatMap(([key, id]) => {
    const text = strings[toStringId(String(id))];
    return text === undefined || text === "" ? [] : [[key, text] as const];
  });
}

// Only after the locale's catalogue has loaded: a bundle that exists before stops
// i18next-resources-to-backend from fetching it, and every other key falls back to English.
export function overlayGameUi(
  i18n: I18n,
  lng: string,
  strings: StringsFile["strings"],
  map: GameUiMap = gameUi,
): void {
  for (const [key, text] of gameUiTexts(strings, map)) {
    i18n.addResource(lng, defaultNS, key, text, { silent: true });
  }
}
