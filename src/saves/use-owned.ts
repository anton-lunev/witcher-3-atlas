import { useAtomValue } from "@effect/atom-react";
import type { ItemId } from "../data/schema.ts";
import { useOwnedBadges } from "./owned-words.ts";
import { ownedItemsAtom } from "./save-view.ts";

export function useOwnedLine(id: ItemId | undefined, category?: string): string | undefined {
  const { line } = useOwnedBadges();
  return useAtomValue(ownedItemsAtom, (items) =>
    id === undefined ? undefined : line(items.get(id), category),
  );
}
