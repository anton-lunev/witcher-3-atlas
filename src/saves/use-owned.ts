import { useAtomValue } from "@effect/atom-react";
import { useTranslation } from "react-i18next";
import type { ItemId } from "../data/schema.ts";
import { ownedLine } from "./owned-words.ts";
import { ownedItemsAtom } from "./save-view.ts";

export function useOwnedLine(id: ItemId | undefined): string | undefined {
  const { t, i18n } = useTranslation();
  return useAtomValue(ownedItemsAtom, (items) =>
    id === undefined ? undefined : ownedLine(items.get(id), t, i18n.language),
  );
}
