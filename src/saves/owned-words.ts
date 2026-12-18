import { useAtomValue } from "@effect/atom-react";
import { useTranslation } from "react-i18next";
import { unreadPartsAtom } from "./save-view.ts";
import type { TFunction } from "i18next";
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
  const unknown = useAtomValue(unreadPartsAtom, (parts) => parts.has("inventory"));
  const badges = (owned: Owned | undefined) =>
    unknown && owned === undefined
      ? [t("save.inventoryUnknown")]
      : ownedWords(owned, t, i18n.language);
  return { badges, line: (owned: Owned | undefined) => badges(owned).join(" · ") || undefined };
}
