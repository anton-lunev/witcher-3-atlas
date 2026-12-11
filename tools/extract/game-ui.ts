import type { GameUiMap } from "../i18n/catalogue.ts";

export interface GameUiDrift {
  readonly key: string;
  readonly id: number;
  readonly reason: string;
}

export const NOT_IN_CATALOGUE = "the key is not in en/ui.json";
export const NOT_IN_ENGLISH = "not in the English table";
export const TEXT_DRIFTED = "the game's English text no longer equals the key's, ignoring case";
export const SHARED_DRIFTED = "another key with this ID drifted";

/**
 * The string IDs of `src/i18n/game-ui.json` the strings files carry, and a row for each key that
 * drifted (locales plan, section 3). An ID ships only when every key mapped to it still matches,
 * since the app lays its text over each of those keys.
 */
export function gameUiIds(
  english: ReadonlyMap<number, string>,
  catalogue: ReadonlyMap<string, string>,
  map: GameUiMap,
): { readonly ship: ReadonlyArray<number>; readonly drift: ReadonlyArray<GameUiDrift> } {
  const reasonOf = (key: string, id: number): string | undefined => {
    const value = catalogue.get(key);
    if (value === undefined) return NOT_IN_CATALOGUE;
    const text = english.get(id);
    if (text === undefined) return NOT_IN_ENGLISH;
    return text.toLowerCase() === value.toLowerCase() ? undefined : TEXT_DRIFTED;
  };
  const entries = Object.entries(map).map(([key, id]) => ({ key, id, reason: reasonOf(key, id) }));
  const drifted = new Set(entries.flatMap(({ id, reason }) => (reason === undefined ? [] : [id])));
  return {
    ship: [...new Set(entries.map(({ id }) => id))].filter((id) => !drifted.has(id)),
    drift: entries.flatMap(({ key, id, reason }) =>
      drifted.has(id) ? [{ key, id, reason: reason ?? SHARED_DRIFTED }] : [],
    ),
  };
}
