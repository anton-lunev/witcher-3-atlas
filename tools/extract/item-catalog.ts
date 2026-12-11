// The item catalogue (docs/data-sources.md, Item catalogue): every item the game defines with a
// name, and every item a map source gives, in one file the views that list items load on demand.
import { join } from "node:path";
import { Order, Schema } from "effect";
import {
  type CatalogItem,
  ItemCatalogFile,
  type ItemIconFile,
  ItemId,
  QuestId,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import type { BrowseFacts } from "./item-details.ts";
import { NPC_WEAPONS_FILE } from "./inventories.ts";
import type { QuestGivers } from "./quest-givers.ts";
import { ITEM_ICON_FOLDER } from "./item-icons.ts";
import { stableJson } from "./json.ts";
import { keyHash } from "./locales.ts";
import { type LootIndex, kindStringId } from "./loot.ts";
import { expansionOf } from "./regions.ts";
import type { ExtractContext } from "./run.ts";

/** A test item, "test" as a word of its ID: each borrows a real sword's name (Item catalogue). */
export const TEST_ITEM = /(?:^|[\s_])test(?:$|[\s_])/i;

/** Why an item the game defines is left out of the catalogue. */
export type CatalogSkip = "no-name" | "test";

/** The name text of `nameKey` in the English table; `undefined` for none or an empty one. */
function nameText(context: Pick<ExtractContext, "english">, nameKey: string | undefined) {
  if (nameKey === undefined) return undefined;
  const id = context.english.keys.get(keyHash(nameKey));
  const text = id === undefined ? undefined : context.english.strings.get(id);
  return text === undefined || text.trim() === "" ? undefined : text;
}

/**
 * The items of the catalogue: every item of `index` with a name text in the English table, less
 * the test items (`TEST_ITEM`); every item of `shown`, which a map source gives, whatever its
 * name; and what a listed diagram or formula crafts, whatever its name, so every craft opens a
 * whole item. Returns them with the count left out for each reason.
 */
export function catalogItemsOf(
  context: Pick<ExtractContext, "english">,
  index: LootIndex,
  shown: ReadonlySet<string>,
): { readonly items: ReadonlySet<string>; readonly skipped: ReadonlyMap<CatalogSkip, number> } {
  const items = new Set<string>();
  const skipped = new Map<CatalogSkip, number>([
    ["no-name", 0],
    ["test", 0],
  ]);
  for (const item of index.items.values()) {
    const listed =
      shown.has(item.name) ||
      (nameText(context, item.nameKey) !== undefined && !TEST_ITEM.test(item.name));
    if (listed) items.add(item.name);
  }
  for (const name of [...items]) {
    const crafted = index.crafts?.get(name)?.crafted;
    if (crafted !== undefined && index.items.has(crafted) && !TEST_ITEM.test(crafted))
      items.add(crafted);
  }
  for (const item of index.items.values()) {
    if (items.has(item.name)) continue;
    const reason: CatalogSkip = nameText(context, item.nameKey) === undefined ? "no-name" : "test";
    skipped.set(reason, (skipped.get(reason) ?? 0) + 1);
  }
  return { items, skipped };
}

/** What the other item stages found that the catalogue's rows carry. */
export interface CatalogSources {
  readonly items: ReadonlySet<string>;
  readonly shown: ReadonlySet<string>;
  readonly icons: ReadonlyMap<string, ItemIconFile>;
  readonly browse: ReadonlyMap<string, BrowseFacts>;
  /** Item name to the quest GUID of a quest item. */
  readonly quests: ReadonlyMap<string, string>;
  /** Item name to the quest GUIDs whose rewards give it. */
  readonly rewards: ReadonlyMap<string, ReadonlySet<string>>;
  /** Quest GUID to its journal title string. */
  readonly titles: ReadonlyMap<string, number | undefined>;
  /** The diagrams and formulae Geralt knows from the start (`readStartingKnowledge`). */
  readonly known?: ReadonlySet<string>;
  /** The account and platform rewards (`readAccountRewards`). */
  readonly account?: ReadonlySet<string>;
  /** Items every inventory that holds them marks unlootable (`scanTemplates`). */
  readonly unlootable?: ReadonlySet<string>;
  /** The quests whose files give or place each item (`readQuestGivers`). */
  readonly givers?: QuestGivers;
}

const decodeQuestId = Schema.decodeSync(QuestId);
const decodeItemId = Schema.decodeSync(ItemId);
const encodeCatalog = Schema.encodeSync(ItemCatalogFile);
const decodeCatalog = Schema.decodeSync(ItemCatalogFile);
const ascending = (values: Iterable<string>): ReadonlyArray<string> =>
  [...new Set(values)].toSorted(Order.String);

/**
 * Writes `catalog.<hash>.json` under `data/items/` and returns its path relative to atlas.json.
 * A shown item's texts are marked through `context`, any other item's through `itemContext`, so
 * the strings file keeps only what the map shows. Adds the `item-catalog` coverage row.
 */
export function buildItemCatalog(
  context: ExtractContext,
  itemContext: ExtractContext,
  index: LootIndex,
  sources: CatalogSources,
  skipped: ReadonlyMap<CatalogSkip, number>,
): string {
  const { items, shown } = sources;
  const craftedBy = new Map<string, Array<string>>();
  for (const name of items) {
    const craft = index.crafts?.get(name);
    if (craft === undefined || !items.has(craft.crafted) || craft.crafted === name) continue;
    craftedBy.set(craft.crafted, [...(craftedBy.get(craft.crafted) ?? []), name]);
  }
  const questIds = new Set<string>();
  const rows = [...items].toSorted(Order.String).flatMap((name): ReadonlyArray<CatalogItem> => {
    const item = index.items.get(name);
    if (item === undefined) return [];
    const marking = shown.has(name) ? context : itemContext;
    const nameStringId = item.nameKey === undefined ? undefined : marking.useKey(item.nameKey);
    const kindId = nameStringId === undefined ? kindStringId(marking, item.category) : undefined;
    const icon = sources.icons.get(name);
    const browse = sources.browse.get(name);
    const expansion = expansionOf(item.definition?.folder ?? "");
    const quest = sources.quests.get(name);
    const givers = sources.givers;
    const rewardOf = ascending([
      ...(sources.rewards.get(name) ?? []),
      ...(givers?.rewards.get(name) ?? []),
    ]);
    // Only the view of an item with no place reads these, so a shown item carries none.
    const unplaced = !shown.has(name);
    const givenBy = unplaced
      ? ascending(givers?.given.get(name) ?? []).filter((each) => !rewardOf.includes(each))
      : [];
    const by = craftedBy.get(name);
    // Only an item with no other way the catalogue knows; a drop's way the page checks itself. A
    // quest that hands the item to Geralt is a way; one that puts it on someone is not.
    const otherWay =
      shown.has(name) ||
      by !== undefined ||
      rewardOf.length > 0 ||
      givenBy.length > 0 ||
      givers?.unnamedGiven.has(name) === true ||
      sources.known?.has(name) === true ||
      sources.account?.has(name) === true;
    const notGiven = otherWay
      ? undefined
      : sources.unlootable?.has(name)
        ? ("unlootable" as const)
        : NPC_WEAPONS_FILE.test(item.definition?.file ?? "")
          ? ("npc-weapon" as const)
          : undefined;
    // An item the files show is never given is put on someone who never gives it.
    const placedBy =
      unplaced && notGiven === undefined
        ? ascending(givers?.placed.get(name) ?? []).filter(
            (each) => !rewardOf.includes(each) && !givenBy.includes(each),
          )
        : [];
    const unnamedQuest =
      !unplaced || rewardOf.length + givenBy.length + placedBy.length > 0
        ? undefined
        : givers?.unnamedGiven.has(name) === true
          ? ("given" as const)
          : notGiven === undefined && givers?.unnamedPlaced.has(name) === true
            ? ("placed" as const)
            : undefined;
    if (quest !== undefined) questIds.add(quest);
    for (const each of [...rewardOf, ...givenBy, ...placedBy]) questIds.add(each);
    return [
      {
        id: decodeItemId(name),
        ...(nameStringId === undefined ? {} : { nameStringId }),
        ...(kindId === undefined ? {} : { kindStringId: kindId }),
        category: item.category,
        ...(item.quality === undefined ? {} : { quality: item.quality }),
        ...(item.quest ? { quest: true as const } : {}),
        ...(icon === undefined ? {} : { icon }),
        ...browse,
        ...(expansion === "base" ? {} : { expansion }),
        ...(shown.has(name) ? { onMap: true as const } : {}),
        ...(by === undefined ? {} : { craftedBy: ascending(by).map((by) => decodeItemId(by)) }),
        ...(rewardOf.length === 0
          ? {}
          : { rewardOf: rewardOf.map((quest) => decodeQuestId(quest)) }),
        ...(quest === undefined ? {} : { questId: decodeQuestId(quest) }),
        ...(sources.known?.has(name) === true ? { known: true as const } : {}),
        ...(sources.account?.has(name) === true ? { account: true as const } : {}),
        ...(notGiven === undefined ? {} : { notGiven }),
        ...(givenBy.length === 0 ? {} : { givenBy: givenBy.map((each) => decodeQuestId(each)) }),
        ...(placedBy.length === 0 ? {} : { placedBy: placedBy.map((each) => decodeQuestId(each)) }),
        ...(unnamedQuest === undefined ? {} : { unnamedQuest }),
      },
    ];
  });
  const quests = ascending(questIds).map((quest) => {
    const raw = sources.titles.get(quest);
    const titleStringId = raw === undefined ? undefined : itemContext.useString(raw);
    return {
      id: decodeQuestId(quest),
      ...(titleStringId === undefined ? {} : { titleStringId }),
    };
  });
  context.coverage.source({
    family: "item-catalog",
    found: index.items.size,
    emitted: rows.length,
    skipped: [
      { reason: "no name text in the English table", count: skipped.get("no-name") ?? 0 },
      { reason: "a test item (TEST_ITEM)", count: skipped.get("test") ?? 0 },
    ],
  });
  const file = decodeCatalog({ items: rows, quests });
  return `data/${ITEM_ICON_FOLDER}/${writeHashed(
    join(context.dataDir, ITEM_ICON_FOLDER),
    "catalog",
    "json",
    stableJson(encodeCatalog(file)),
  )}`;
}
