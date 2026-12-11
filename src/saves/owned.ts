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
}

const NONE: Owned = { carried: 0, stash: 0, equipped: false };

// The save the atlas shows: none in "Manual marks only" (docs/ui.md section 6.24).
export const shownSaveOf = (
  source: SaveSource | undefined,
  choice: SaveChoice,
): SaveSource | undefined => (choice.mode === "manual" ? undefined : source);

const lastOwned = new WeakMap<SaveInventory, ReadonlyMap<ItemId, Owned>>();

// Per item, what the save holds: rows of one name add up, an equipped item is also carried, and
// the stash counts apart (save-sync plan, Amendment: inventory and equipment).
export function ownedItemsOf(snapshot: SaveSnapshot | undefined): ReadonlyMap<ItemId, Owned> {
  const inventory = snapshot?.inventory;
  if (inventory === undefined) return new Map();
  const known = lastOwned.get(inventory);
  if (known !== undefined) return known;
  const owned = new Map<ItemId, Owned>();
  const add = (rows: ReadonlyArray<SaveItem>, where: "carried" | "stash") => {
    for (const { item, quantity } of rows) {
      const current = owned.get(item) ?? NONE;
      owned.set(item, { ...current, [where]: current[where] + quantity });
    }
  };
  add(inventory.items, "carried");
  add(inventory.stash ?? [], "stash");
  for (const { item } of inventory.equipped) {
    owned.set(item, { ...(owned.get(item) ?? NONE), equipped: true });
  }
  lastOwned.set(inventory, owned);
  return owned;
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
    const current = names.get(name) ?? NONE;
    names.set(name, {
      carried: current.carried + each.carried,
      stash: current.stash + each.stash,
      equipped: current.equipped || each.equipped,
    });
  }
  return names;
}

export const isOwned = (owned: Owned | undefined): boolean =>
  owned !== undefined && (owned.equipped || owned.carried > 0 || owned.stash > 0);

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
