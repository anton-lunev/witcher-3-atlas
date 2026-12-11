import gameUi from "../../src/i18n/game-ui.json" with { type: "json" };
import en from "../../src/i18n/locales/en/ui.json" with { type: "json" };
import type { FixturePart } from "./build.ts";

/**
 * Two keys of `src/i18n/game-ui.json`, with the fixture's own Russian for them: the extract ships
 * their IDs, and the app shows that Russian over the catalogue's drafted line.
 */
export const GAME_UI_FIXTURE = [
  {
    key: "filters.heading",
    id: gameUi["filters.heading"],
    english: en.filters.heading,
    russian: "Фильтры фикстуры",
  },
  {
    key: "nav.worldMap",
    id: gameUi["nav.worldMap"],
    english: en.nav.worldMap,
    russian: "Карта мира фикстуры",
  },
] as const;

export const gameUiPart: FixturePart = {
  resources: [],
  textures: [],
  strings: GAME_UI_FIXTURE.map(({ id, english }) => ({ id, text: english })),
};
