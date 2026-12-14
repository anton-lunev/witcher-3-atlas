import { useAtomValue } from "@effect/atom-react";
import { useTranslation } from "react-i18next";
import type { ItemId, StringId } from "../data/schema.ts";
import type { Owned } from "./owned.ts";
import { ownedLine } from "./owned-words.ts";
import { ownedItemsAtom, ownedNamesAtom } from "./save-view.ts";

// What the shown save holds of an item: every item of its name, else its own ID.
export function useOwned(
  id: ItemId | undefined,
  name: StringId | undefined,
  enabled = true,
): Owned | undefined {
  const byName = useAtomValue(ownedNamesAtom);
  const byId = useAtomValue(ownedItemsAtom);
  if (!enabled) return undefined;
  return (
    (name === undefined ? undefined : byName.get(name)) ??
    (id === undefined ? undefined : byId.get(id))
  );
}

export function useOwnedLine(
  id: ItemId | undefined,
  name: StringId | undefined,
  enabled = true,
): string | undefined {
  const { t, i18n } = useTranslation();
  return ownedLine(useOwned(id, name, enabled), t, i18n.language);
}
