// No browser import: the unit tests run this module in Node.
import type {
  EquipmentSlot,
  ItemId,
  SaveInventory,
  SaveItem,
  SaveSnapshot,
  StringId,
} from "../data/schema.ts";
import type { SaveChoice, SaveSource } from "./progress.ts";

export interface Owned {
  readonly carried: number;
  readonly stash: number;
  readonly equipped: boolean;
  readonly known?: true;
}

const NONE: Owned = { carried: 0, stash: 0, equipped: false };

// The save the atlas shows: none in "Manual marks only" (docs/ui.md section 6.24).
export const shownSaveOf = (
  source: SaveSource | undefined,
  choice: SaveChoice,
): SaveSource | undefined => (choice.mode === "manual" ? undefined : source);

const lastOwned = new WeakMap<SaveSnapshot, ReadonlyMap<ItemId, Owned>>();

// Cache by snapshot because learned recipes can differ even when two saves share an inventory.
export function ownedItemsOf(snapshot: SaveSnapshot | undefined): ReadonlyMap<ItemId, Owned> {
  if (snapshot === undefined) return new Map();
  const cached = lastOwned.get(snapshot);
  if (cached !== undefined) return cached;
  const { inventory, knownRecipes } = snapshot;
  const owned = new Map<ItemId, Owned>();
  const add = (rows: ReadonlyArray<SaveItem>, where: "carried" | "stash") => {
    for (const { item, quantity } of rows) {
      const current = owned.get(item) ?? NONE;
      owned.set(item, { ...current, [where]: current[where] + quantity });
    }
  };
  add(inventory?.items ?? [], "carried");
  add(inventory?.stash ?? [], "stash");
  for (const { item } of inventory?.equipped ?? []) {
    owned.set(item, { ...(owned.get(item) ?? NONE), equipped: true });
  }
  for (const item of knownRecipes ?? []) {
    owned.set(item, { ...(owned.get(item) ?? NONE), known: true });
  }
  lastOwned.set(snapshot, owned);
  return owned;
}

const added = (current: Owned, each: Owned): Owned => ({
  carried: current.carried + each.carried,
  stash: current.stash + each.stash,
  equipped: current.equipped || each.equipped,
  ...(current.known || each.known ? { known: true } : {}),
});

const nameIndexes = new WeakMap<object, ReadonlyMap<ItemId, StringId>>();
export function nameIndex(
  items: ReadonlyArray<{ readonly id: ItemId; readonly nameStringId?: StringId | undefined }>,
): ReadonlyMap<ItemId, StringId> {
  const known = nameIndexes.get(items);
  if (known !== undefined) return known;
  const index = new Map(
    items.flatMap(({ id, nameStringId }) =>
      nameStringId === undefined ? [] : [[id, nameStringId] as const],
    ),
  );
  nameIndexes.set(items, index);
  return index;
}

// The same, per name string: the Items tab lists one row per name, and many items share one.
export function ownedNamesOf(
  owned: ReadonlyMap<ItemId, Owned>,
  nameOf: (id: ItemId) => StringId | undefined,
): ReadonlyMap<StringId, Owned> {
  const names = new Map<StringId, Owned>();
  for (const [id, each] of owned) {
    const name = nameOf(id);
    if (name === undefined) continue;
    names.set(name, added(names.get(name) ?? NONE, each));
  }
  return names;
}

export function ownedOfNames(
  owned: ReadonlyMap<StringId, Owned>,
  ids: Iterable<StringId>,
): Owned | undefined {
  let total: Owned | undefined;
  for (const id of ids) {
    const each = owned.get(id);
    if (each !== undefined) total = added(total ?? NONE, each);
  }
  return total;
}

export const isOwned = (owned: Owned | undefined): boolean =>
  owned !== undefined &&
  (owned.equipped || owned.carried > 0 || owned.stash > 0 || owned.known === true);

// The slots the Character panel lays out, in its order: Geralt's gear, then the horse's.
export const GEAR_SLOTS = [
  "steelSword",
  "silverSword",
  "armor",
  "gloves",
  "pants",
  "boots",
  "rangedWeapon",
  "bolt",
  "petard1",
  "petard2",
  "potion1",
  "potion2",
  "potion3",
  "potion4",
  "quickslot1",
  "quickslot2",
  "skillMutagen1",
  "skillMutagen2",
  "skillMutagen3",
  "skillMutagen4",
] as const satisfies ReadonlyArray<EquipmentSlot>;
export const HORSE_SLOTS = [
  "horseSaddle",
  "horseBag",
  "horseBlinders",
  "horseTrophy",
] as const satisfies ReadonlyArray<EquipmentSlot>;
export type ShownSlot = (typeof GEAR_SLOTS)[number] | (typeof HORSE_SLOTS)[number];

export const slotItems = (inventory: SaveInventory): ReadonlyMap<EquipmentSlot, ItemId> =>
  new Map(inventory.equipped.map(({ slot, item }) => [slot, item]));
