import { useAtomValue } from "@effect/atom-react";
import { useTranslation } from "react-i18next";
import { unreadPartsAtom } from "./save-view.ts";
import type { TFunction } from "i18next";
import type { SavePart } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type { Owned } from "./owned.ts";

// The hook's own type runs too deep for the compiler with this many keys.
type T = TFunction;

// "Equipped · In inventory (3) · In stash · Learned": where the shown save holds the item
// (docs/ui.md 6.25, Save badges).
function ownedWords(owned: Owned | undefined, t: T, language: string): Array<string> {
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

export function useOwnedBadges() {
  const { t, i18n } = useTranslation();
  return ownedBadges(useAtomValue(unreadPartsAtom), t, i18n.language);
}

export function ownedBadges(unread: ReadonlySet<SavePart>, t: T, language: string) {
  const badges = (owned: Owned | undefined, category?: string) => {
    const words = ownedWords(owned, t, language);
    if (unread.has("inventory")) words.unshift(t("save.inventoryUnknown"));
    if (
      unread.has("recipes") &&
      (category === "crafting_schematic" || category === "alchemy_recipe")
    )
      words.push(t("save.recipesUnknown"));
    return words;
  };
  return {
    badges,
    line: (owned: Owned | undefined, category?: string) =>
      badges(owned, category).join(" · ") || undefined,
  };
}
