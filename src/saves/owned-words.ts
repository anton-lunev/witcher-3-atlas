import type { TFunction } from "i18next";
import { formatNumber } from "../i18n/numbers.ts";
import type { Owned } from "./owned.ts";

// The hook's own type runs too deep for the compiler with this many keys.
type T = TFunction;

// "Equipped · In inventory (3) · In stash · Learned": where the shown save holds the item
// (docs/ui.md 6.25, Save badges).
export function ownedWords(owned: Owned | undefined, t: T, language: string): Array<string> {
  if (owned === undefined) return [];
  return [
    ...(owned.equipped ? [t("items.equipped")] : []),
    ...(owned.carried > 0
      ? [
          t("items.inInventory", {
            count: owned.carried,
            formatted: formatNumber(owned.carried, language),
          }),
        ]
      : []),
    ...(owned.stash > 0 ? [t("items.inStash")] : []),
    ...(owned.known === true ? [t("items.learned")] : []),
  ];
}

export const ownedLine = (owned: Owned | undefined, t: T, language: string): string | undefined =>
  ownedWords(owned, t, language).join(" · ") || undefined;
