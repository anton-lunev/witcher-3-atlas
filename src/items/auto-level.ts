import { Schema } from "effect";
import type { CatalogItem, SearchItem } from "../data/schema.ts";

interface LevelledItem {
  readonly level?: number | undefined;
  readonly gear?: SearchItem["gear"];
  readonly scales?: CatalogItem["scales"];
}

export function hasAutoLevel(item: LevelledItem): boolean {
  return (
    item.scales !== undefined ||
    item.gear?.autogen !== undefined ||
    item.gear?.variants?.some((variant) => variant.autogen !== undefined) === true
  );
}

export const AutoLevelChoice = Schema.Literals(["only", "fixed"]);
export type AutoLevelChoice = typeof AutoLevelChoice.Type;

export function matchesAutoLevel(item: LevelledItem, choice: AutoLevelChoice | undefined): boolean {
  if (choice === undefined) return true;
  if (choice === "only") return hasAutoLevel(item);
  return item.level !== undefined && !hasAutoLevel(item);
}
