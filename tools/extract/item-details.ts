// The item tooltips (docs/data-sources.md, Item tooltip): what the game's inventory tooltip shows
// of an item that its definition holds, written in `ITEM_DETAIL_SHARDS` files under `data/items/`.
import { join } from "node:path";
import { Order, Schema } from "effect";
import { damageTypes } from "../../src/data/gear.ts";
import {
  ITEM_DETAIL_SHARDS,
  OTHER_METAL,
  itemShard,
  itemStat,
  rounded,
} from "../../src/data/item-details.ts";
import {
  type AbilityStat,
  type CatalogItem,
  type ItemCraft,
  ItemDetailsFile,
  type ItemFacts,
  type ItemIconFile,
  type ItemLabels,
  ItemQuality,
  type ItemRef,
  ItemSetTag,
  type ItemStat,
  type LootFile,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { readCraftedAbilities } from "./crafted-abilities.ts";
import { decodeItemId } from "./ids.ts";
import { ITEM_ICON_FOLDER } from "./item-icons.ts";
import { PRIMARY, levelFacts, totalsOf } from "./item-levels.ts";
import { type SetAbilities, itemSet, readSetAbilities } from "./item-sets.ts";
import { byKey, stableJson } from "./json.ts";
import {
  type AbilityAttribute,
  type ItemDraft,
  type LootIndex,
  kindKey,
  kindStringId,
} from "./loot.ts";
import { expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";

/** Attributes with a line of their own, or that the tooltip does not show as a stat. */
const NOT_STATS: ReadonlySet<string> = new Set([
  "weight",
  "quality",
  "level",
  "item_level_min",
  "item_level_max",
  "durability",
]);
/** The attribute types summed into a stat; `mult` scales another attribute and has no line. */
const SUMMED: ReadonlySet<string> = new Set(["base", "add", ""]);
/** Categories whose tooltip shows no description (`GetBaseItemData`, guiTooltipComponent.ws). */
const NO_DESCRIPTION: ReadonlySet<string> = new Set([
  "steelsword",
  "silversword",
  "armor",
  "boots",
  "gloves",
  "pants",
  "crossbow",
  "secondary",
]);
const SECONDARY_TAG = "SecondaryWeapon";
const RARITY_KEYS: ReadonlyArray<readonly [number, string]> = [
  [1, "panel_inventory_item_rarity_type_common"],
  [2, "panel_inventory_item_rarity_type_masterwork"],
  [3, "panel_inventory_item_rarity_type_magic"],
  [4, "panel_inventory_item_rarity_type_relic"],
  [5, "panel_inventory_item_rarity_type_set"],
];

const isSetTag = Schema.is(ItemSetTag);
const encodeDetails = Schema.encodeSync(ItemDetailsFile);
const decodeDetails = Schema.decodeSync(ItemDetailsFile);

function statParts(
  context: ExtractContext,
  attributes: ReadonlyArray<AbilityAttribute>,
): ReadonlyArray<AbilityStat> {
  return attributes.flatMap(({ name: attribute, type, min, max }): ReadonlyArray<AbilityStat> => {
    if (NOT_STATS.has(attribute) || !(SUMMED.has(type) || type === "mult")) return [];
    const nameStringId = context.useKey(`attribute_name_${attribute.toLowerCase()}`);
    if (nameStringId === undefined) return [];
    const part = type === "" ? "base" : type;
    return [{ attribute, nameStringId, [part]: { min, max: Math.max(min, max) } }];
  });
}

const LEVEL_TAGS = ["EP1", "OlgierdSabre"] as const;
const isQuality = Schema.is(ItemQuality);

// `GetItemQuality` (inventoryComponent.ws) reads the additive part, which a copy rolls once.
function qualityRange(attributes: ReadonlyArray<AbilityAttribute>) {
  let min = 0;
  let max = 0;
  for (const attribute of attributes) {
    if (attribute.name !== "quality" || attribute.type !== "add") continue;
    min += attribute.min;
    max += Math.max(attribute.min, attribute.max);
  }
  return min !== max && isQuality(min) && isQuality(max) ? { min, max } : undefined;
}

function savedAbilities(
  context: ExtractContext,
  index: LootIndex,
): NonNullable<LootFile["abilities"]> {
  if (!index.abilities?.size) return [];
  const crafted = readCraftedAbilities(context.game);
  return [...index.abilities]
    .filter(
      ([name]) =>
        /^(autogen_|MA_|quality_(magical|masterwork)_)/.test(name) ||
        crafted.names.has(name) ||
        (index.abilityTags?.get(name) ?? []).some((tag) => crafted.tags.has(tag)),
    )
    .toSorted(byKey)
    .map(([name, attributes]) => [name, statParts(context, attributes)]);
}

/** The stat lines, level, weight and set bonuses of `item` from its definition and base abilities. */
function itemFacts(
  context: ExtractContext,
  index: LootIndex,
  item: ItemDraft,
  multiplied: ReadonlySet<string>,
  sets: SetAbilities = new Map(),
): ItemFacts | undefined {
  const definition = item.definition;
  if (definition === undefined) return undefined;
  const sums = new Map<string, { min: number; max: number }>();
  let weight: number | undefined;
  const attributes = definition.abilities.flatMap((name) => index.abilities?.get(name) ?? []);
  for (const attribute of attributes) {
    if (attribute.name === "weight" && SUMMED.has(attribute.type)) {
      weight = (weight ?? 0) + attribute.min;
    }
    if (NOT_STATS.has(attribute.name) || !SUMMED.has(attribute.type)) continue;
    const sum = sums.get(attribute.name) ?? { min: 0, max: 0 };
    sums.set(attribute.name, { min: sum.min + attribute.min, max: sum.max + attribute.max });
  }
  const levels = levelFacts(
    item.name,
    item.category,
    item.quality ?? 0,
    definition,
    index.abilities,
  );
  const primary = levels?.kind === "player" ? undefined : levels?.primary;
  if (primary !== undefined) {
    const sum = sums.get(primary.attribute) ?? { min: 0, max: 0 };
    sums.set(primary.attribute, {
      min: sum.min + primary.added.min,
      max: sum.max + primary.added.max,
    });
  }
  const scalingAttribute = PRIMARY.get(item.category);
  const stats = [...sums]
    .filter(
      ([name, { min, max }]) =>
        (min !== 0 || max !== 0) &&
        OTHER_METAL.get(item.category) !== name &&
        // A stat the player's level sets has no number to show.
        !(levels?.kind === "player" && name === scalingAttribute),
    )
    .toSorted(Order.mapInput(Order.String, ([name]: readonly [string, unknown]) => name))
    .flatMap(([name, { min, max }]): ReadonlyArray<ItemStat> => {
      const nameStringId = context.useKey(`attribute_name_${name.toLowerCase()}`);
      if (nameStringId === undefined) return [];
      return [itemStat(name, nameStringId, min, max)];
    });
  const category = definition.tags.includes(SECONDARY_TAG) ? "secondary" : item.category;
  const typeStringId = context.useKey(kindKey(category));
  const set = itemSet(definition.tags, sets, (key) => context.useKey(key));
  const scalingName =
    scalingAttribute === undefined
      ? undefined
      : context.useKey(`attribute_name_${scalingAttribute.toLowerCase()}`);
  const scaling =
    levels === undefined || !levels.merchant
      ? undefined
      : {
          where: levels.kind === "player" ? ("everywhere" as const) : ("merchants" as const),
          ...(scalingAttribute === undefined ? {} : { attribute: scalingAttribute }),
          ...(scalingName === undefined ? {} : { nameStringId: scalingName }),
        };
  const level = levels === undefined || levels.kind === "player" ? undefined : levels.level;
  const separate = new Set<string>();
  if (scaling?.attribute !== undefined) separate.add(scaling.attribute);
  const damage = damageTypes(item.category);
  for (const { name, type } of attributes) {
    // The tooltip includes additions, but the required level reads only base armour and damage.
    const levelStat = name === scalingAttribute || damage.includes(name);
    if (type === "mult" || (type === "add" && (multiplied.has(name) || levelStat)))
      separate.add(name);
  }
  const parts = statParts(
    context,
    attributes.filter(({ name }) => separate.has(name)),
  );
  const descriptionStringId =
    definition.descriptionKey === undefined || NO_DESCRIPTION.has(category)
      ? undefined
      : context.useKey(definition.descriptionKey);
  const setTag = definition.tags.find(isSetTag);
  const expansion = expansionOf(definition.folder);
  const rolledQuality = qualityRange(attributes);
  const levelTags = LEVEL_TAGS.filter(
    (tag) => levels !== undefined && definition.tags.includes(tag),
  );
  const otherMetal =
    item.category === "steelsword"
      ? totalsOf(definition.abilities, index.abilities).base.get("SilverDamage")
      : undefined;
  return {
    category,
    ...(setTag === undefined ? {} : { setTag }),
    ...(expansion === "base" ? {} : { expansion }),
    ...(typeStringId === undefined ? {} : { typeStringId }),
    ...(descriptionStringId === undefined ? {} : { descriptionStringId }),
    ...(level === undefined ? {} : { level: level.min }),
    ...(level === undefined || level.max === level.min ? {} : { levelMax: level.max }),
    ...(scaling === undefined ? {} : { scaling }),
    ...(weight === undefined || weight <= 0 ? {} : { weight: rounded(weight) }),
    ...(definition.price === undefined || definition.price <= 0
      ? {}
      : { price: Math.round(definition.price) }),
    ...(rolledQuality === undefined ? {} : { rolledQuality }),
    ...(levelTags.length === 0 ? {} : { levelTags }),
    ...(otherMetal === undefined ? {} : { otherMetal }),
    stats,
    ...(parts.length === 0 && scaling === undefined ? {} : { statParts: parts }),
    ...(set === undefined ? {} : { set }),
  };
}

function itemRef(
  context: ExtractContext,
  index: LootIndex,
  icons: ReadonlyMap<string, ItemIconFile>,
  name: string,
  quantity: number,
): ItemRef {
  const item = index.items.get(name);
  const nameStringId = item?.nameKey === undefined ? undefined : context.useKey(item.nameKey);
  const icon = icons.get(name);
  const kindId =
    nameStringId === undefined && item !== undefined
      ? kindStringId(context, item.category)
      : undefined;
  return {
    item: decodeItemId(name),
    ...(nameStringId === undefined ? {} : { nameStringId }),
    ...(kindId === undefined ? {} : { kindStringId: kindId }),
    ...(icon === undefined ? {} : { icon }),
    ...(item?.quality === undefined ? {} : { quality: item.quality }),
    quantity,
  };
}

/** The items a diagram or formula among `items` names: what it crafts and its ingredients. */
export function craftedItems(index: LootIndex, items: Iterable<string>): ReadonlySet<string> {
  const named = new Set<string>();
  for (const item of items) {
    const craft = index.crafts?.get(item);
    if (craft === undefined) continue;
    named.add(craft.crafted);
    for (const ingredient of craft.ingredients) named.add(ingredient.item);
  }
  return named;
}

/** What `buildItemDetails` writes: the shard paths, the labels and each item's level and set. */
interface ItemDetailsBuilt {
  readonly details: ReadonlyArray<string>;
  readonly labels: ItemLabels;
  readonly abilities: NonNullable<LootFile["abilities"]>;
  readonly browse: ReadonlyMap<string, BrowseFacts>;
}

/** The facts the Items tab filters a catalogue row by: its required level, its set and scaling. */
export type BrowseFacts = Pick<CatalogItem, "level" | "levelMax" | "setTag" | "scales">;

/**
 * Writes the tooltips of `items` (item names) in `ITEM_DETAIL_SHARDS` files, an item in the
 * shard `itemShard` picks, and returns their paths in shard order with the tooltip's labels.
 * An item no file defines has no tooltip. Each item's texts are marked through `contextOf` its
 * name, so the strings file holds only the shown items' texts (Item catalogue).
 */
export function buildItemDetails(
  context: ExtractContext,
  index: LootIndex,
  items: ReadonlySet<string>,
  icons: ReadonlyMap<string, ItemIconFile>,
  contextOf: (item: string) => ExtractContext = () => context,
): ItemDetailsBuilt {
  const shards: Array<Array<ItemDetailsFile["items"][number]>> = Array.from(
    { length: ITEM_DETAIL_SHARDS },
    () => [],
  );
  const sets = readSetAbilities(context.game);
  const abilities = savedAbilities(context, index);
  const multiplied = new Set(
    abilities.flatMap(([, parts]) =>
      parts.flatMap(({ attribute, mult }) => (mult === undefined ? [] : [attribute])),
    ),
  );
  const browse = new Map<string, BrowseFacts>();
  for (const name of [...items].toSorted(Order.String)) {
    const item = index.items.get(name);
    if (item === undefined) continue;
    const marking = contextOf(name);
    const facts = itemFacts(marking, index, item, multiplied, sets);
    if (facts === undefined) continue;
    // `merchants` is an `AutogenUseLevelRange` item: found, it is held to its level range.
    const scales =
      facts.scaling === undefined
        ? undefined
        : facts.scaling.where === "everywhere"
          ? ("everywhere" as const)
          : ("range" as const);
    if (facts.level !== undefined || facts.setTag !== undefined || scales !== undefined) {
      browse.set(name, {
        ...(facts.level === undefined ? {} : { level: facts.level }),
        ...(facts.levelMax === undefined ? {} : { levelMax: facts.levelMax }),
        ...(facts.setTag === undefined ? {} : { setTag: facts.setTag }),
        ...(scales === undefined ? {} : { scales }),
      });
    }
    const draft = index.crafts?.get(name);
    let craft: ItemCraft | undefined;
    if (draft !== undefined) {
      const crafted = index.items.get(draft.crafted);
      const craftedFacts =
        crafted === undefined ? undefined : itemFacts(marking, index, crafted, multiplied, sets);
      craft = {
        kind: draft.kind,
        crafted: {
          ...itemRef(marking, index, icons, draft.crafted, draft.quantity),
          ...(craftedFacts === undefined ? {} : { facts: craftedFacts }),
        },
        ingredients: draft.ingredients.map((ingredient) =>
          itemRef(marking, index, icons, ingredient.item, ingredient.quantity),
        ),
      };
    }
    shards[itemShard(name, ITEM_DETAIL_SHARDS)]?.push({
      id: decodeItemId(name),
      ...facts,
      ...(craft === undefined ? {} : { craft }),
    });
  }
  const folder = join(context.dataDir, ITEM_ICON_FOLDER);
  const details = shards.map(
    (items, shard) =>
      `data/${ITEM_ICON_FOLDER}/${writeHashed(
        folder,
        `details-${shard}`,
        "json",
        stableJson(encodeDetails(decodeDetails({ items }))),
      )}`,
  );
  const requiredLevel = context.useKey("panel_inventory_item_requires_level");
  const weight = context.useKey("attribute_name_weight");
  return {
    details,
    abilities,
    browse,
    labels: {
      ...(requiredLevel === undefined ? {} : { requiredLevel }),
      ...(weight === undefined ? {} : { weight }),
      rarity: RARITY_KEYS.flatMap(([quality, name]) => {
        const nameStringId = context.useKey(name);
        return nameStringId === undefined ? [] : [{ quality, nameStringId }];
      }),
    },
  };
}
