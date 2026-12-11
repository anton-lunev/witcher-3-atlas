import { readFileSync } from "node:fs";
import { join } from "node:path";

export type GameUiMap = Readonly<Record<string, number>>;

const root = join(import.meta.dirname, "..", "..");
export const GAME_UI_FILE = join(root, "src", "i18n", "game-ui.json");
export const catalogueFile = (locale: string): string =>
  join(root, "src", "i18n", "locales", locale, "ui.json");

// Every leaf of a nested i18next catalogue, as a dotted key and its text.
export function catalogueLeaves(catalogue: unknown, prefix = ""): Array<readonly [string, string]> {
  if (typeof catalogue !== "object" || catalogue === null) return [];
  return Object.entries(catalogue).flatMap(([name, value]) => {
    const key = prefix === "" ? name : `${prefix}.${name}`;
    return typeof value === "string" ? [[key, value] as const] : catalogueLeaves(value, key);
  });
}

export const readJson = (file: string): unknown => JSON.parse(readFileSync(file, "utf8"));

export function readGameUiMap(file = GAME_UI_FILE): GameUiMap {
  const map = readJson(file);
  if (typeof map !== "object" || map === null) throw new Error(`${file} is not an object`);
  return Object.fromEntries(
    Object.entries(map).map(([key, id]) => {
      if (!Number.isSafeInteger(id)) throw new Error(`${file}: ${key} is not a string ID`);
      return [key, Number(id)];
    }),
  );
}
