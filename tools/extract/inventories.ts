// Fixed inventories (docs/data-sources.md, Fixed inventories): the items a template's own
// `CInventoryDefinition` gives whatever is placed or spawned from it, apart from any loot table.
import type { Resource } from "./cr2w.ts";
import type { Bounds, ItemDraft } from "./loot.ts";
import { chunkFields } from "./stored-fields.ts";

/** One item of a template's `CInventoryDefinition`. */
export const INVENTORY_ENTRY_CLASS = "CInventoryDefinitionEntry";
/** The initializer that names one item; `CInventoryInitializerRandom` picks among several and is not read. */
export const UNIFORM_INITIALIZER = "CInventoryInitializerUniform";
/** The item tags the loot window reads (`hudModuleLootPopup.ws` lines 346 and 371). */
export const NO_DROP_TAG = "NoDrop";
export const NO_SHOW_TAG = "NoShow";
export const LOOTABLE_TAG = "Lootable";
/**
 * The entity classes whose template's inventory is a container's contents: the report's container
 * classes that hold a fixed item in build 5.0.0.1145604 (docs/data-sources.md, Fixed inventories).
 */
export const FIXED_CONTAINER_CLASSES: ReadonlySet<string> = new Set([
  "W3AnimatedContainer",
  "W3Container",
  "W3ClueStash",
  "W3treasureHuntContainer",
  "W3ActorRemains",
  "W3MonsterClue",
]);
/** An actor: its inventory goes to its remains when it dies. */
export const ACTOR_CLASS = /NPC|^CActor$/;
/** A file whose items the game defines as NPCs' weapons only. */
export const NPC_WEAPONS_FILE = /(?:^|\/)def_item_npcweapons\.xml$/;

export interface InventoryEntry {
  readonly item: string;
  readonly quantity: Bounds;
  /** `probability`, a percentage; `undefined` when not stored, which always gives the item. */
  readonly probability: number | undefined;
  /** `isLootable`, true when not stored (the class default). */
  readonly lootable: boolean;
}

/** The uniform entries of `resource`'s own `CInventoryDefinitionEntry` chunks, and how many name no one item. */
export function inventoryEntries(resource: Resource): {
  readonly entries: ReadonlyArray<InventoryEntry>;
  readonly unread: number;
} {
  const entries: Array<InventoryEntry> = [];
  let unread = 0;
  for (const chunk of resource.chunks) {
    if (chunk.className !== INVENTORY_ENTRY_CLASS) continue;
    const fields = chunkFields(resource, chunk);
    const at = fields.chunk("initializer");
    const initializer = at === undefined ? undefined : resource.chunks[at];
    const item =
      initializer?.className === UNIFORM_INITIALIZER
        ? chunkFields(resource, initializer).string("itemName")
        : undefined;
    if (item === undefined || item === "") {
      unread++;
      continue;
    }
    const min = fields.number("quantityMin") ?? 1;
    entries.push({
      item,
      quantity: { min, max: Math.max(min, fields.number("quantityMax") ?? min) },
      probability: fields.number("probability"),
      lootable: fields.boolean("isLootable") ?? true,
    });
  }
  return { entries, unread };
}

/** The loot window's rule: an item it lists, by its tags, when a container or remains holds it. */
export function lootableItem(item: ItemDraft | undefined): boolean {
  const tags = item?.definition?.tags ?? [];
  if (item === undefined) return false;
  return (
    tags.includes(LOOTABLE_TAG) || (!tags.includes(NO_DROP_TAG) && !tags.includes(NO_SHOW_TAG))
  );
}
