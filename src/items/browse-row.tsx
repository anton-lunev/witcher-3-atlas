import { lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import type { CatalogItem, ItemId, SearchFile, StringId } from "../data/schema.ts";
import { useAtomValue } from "@effect/atom-react";
import { type GearRow, rankedRow } from "./gear-for-level.ts";
import { equippedAtom, levelAtom } from "./equipped-gear.ts";
import { type CatalogRow, withCatalogStrings } from "./catalog-browse.ts";
import { type ItemCatalogState, useItemCatalog } from "./useItemCatalog.ts";
import type { RowName } from "./row-names.ts";
import type { TFunction } from "i18next";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { SUB_TEXT } from "../ui/classes.ts";
import {
  ItemIcon,
  type ItemLevels,
  type ItemLook,
  ItemPopover,
  ItemTip,
  LINE_TEXT,
  QUALITY,
  type SavedCopy,
} from "../ui/ItemList.tsx";
import { type LootWays, creatureCount, withoutQuestLoot } from "./loot-ways.ts";
import { chooseLabel, distinctionLine, levelText, type RowWords } from "./row-label.ts";
import type { RegionTotal } from "./sources.ts";
import { useWhereElse } from "./WhereElse.tsx";
import { autoLevelOf, entryAutoLevel } from "./auto-level.ts";
import { AutoLevelMark, MARKED_NAME } from "./AutoLevelMark.tsx";

const DIAGRAM = "crafting_schematic";

// The hook's own type runs too deep for the compiler with this many keys.
type T = TFunction;

// A Gwent card's places summed over the regions, for a catalogue row of its name.
export type CardTotal = Pick<RegionTotal, "won" | "sold" | "found" | "random">;

// "No place on the map · 9 creatures · 2 recipes", "No known source": a catalogue row says
// first that it has no place, so it never reads as a row with pins (docs/ui.md section 6.25). A
// Gwent card of the name has its places, so its row says those instead.
function catalogFacts(
  row: CatalogRow,
  ways: LootWays | undefined,
  card: CardTotal | undefined,
  t: T,
  language: string,
): ReadonlyArray<string> {
  const { entry } = row;
  const count = (
    key:
      | "items.browse.kind.crafted"
      | "items.browse.kind.dropped"
      | "items.browse.kind.reward"
      | "items.browse.kind.given"
      | "items.browse.kind.placed"
      | "items.browse.kind.won"
      | "items.browse.kind.sold"
      | "items.browse.kind.found",
    value: number,
  ) => (value === 0 ? [] : [t(key, { count: value, formatted: formatNumber(value, language) })]);
  if (card !== undefined && card.won + card.sold + card.found + card.random > 0)
    return [
      ...count("items.browse.kind.won", card.won),
      ...count("items.browse.kind.sold", card.sold),
      ...count("items.browse.kind.found", card.found),
      ...(card.random > 0 ? [t("items.browse.kind.random")] : []),
    ];
  const given = withoutQuestLoot(entry.givenBy, ways).length;
  // A quest that puts it in a container counts as placing it, as the catalogue's do; an item on
  // the map has no `placedBy`.
  const placed = withoutQuestLoot(entry.placedBy, ways).length + (ways?.placed.length ?? 0);
  const how = [
    ...(entry.known ? [t("items.browse.kind.known")] : []),
    ...count("items.browse.kind.dropped", ways === undefined ? 0 : creatureCount(ways)),
    ...(ways?.manyCreatures === true ? [t("items.browse.kind.droppedByMany")] : []),
    ...(ways !== undefined && (ways.quests.length > 0 || ways.questLoot)
      ? [t("items.browse.kind.questLoot")]
      : entry.unnamedQuest === "given"
        ? [t("items.browse.kind.givenUnknown")]
        : entry.unnamedQuest === "placed" || ways?.placedUnknown === true
          ? [t("items.browse.kind.placedUnknown")]
          : []),
    ...(ways?.shop === true ? [t("items.browse.kind.shop")] : []),
    ...(ways?.containers === true ? [t("items.browse.kind.containers")] : []),
    ...(ways?.herb === true ? [t("items.browse.kind.herb")] : []),
    ...count("items.browse.kind.crafted", entry.craftedBy.length),
    ...count("items.browse.kind.reward", entry.rewardOf.length),
    ...count("items.browse.kind.given", given),
    ...count("items.browse.kind.placed", placed),
    ...(entry.account ? [t("items.browse.kind.account")] : []),
  ];
  if (how.length > 0) return [t("items.browse.kind.noPlace"), ...how];
  // Until the loot file says how, no row claims that nothing gives it.
  if (ways === undefined) return [t("items.browse.kind.noPlace")];
  return [entry.notGiven ? t("items.browse.kind.notGiven") : t("items.browse.kind.noSource")];
}

export function CatalogFacts(props: {
  readonly row: CatalogRow;
  readonly ways: LootWays | undefined;
  readonly card: CardTotal | undefined;
  readonly distinction: string;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const facts = [
    levelText(props.row.entry, t, i18n.language),
    props.distinction,
    ...catalogFacts(props.row, props.ways, props.card, t, i18n.language),
  ];
  return <span className={SUB_TEXT}>{facts.filter(Boolean).join(" · ")}</span>;
}

interface ListedItem extends ItemLook, ItemLevels {
  readonly nameStringId: StringId;
  // A catalogue row's own; a map row's comes from its search row's gear facts.
  readonly scales?: CatalogItem["scales"];
}

function craftedCategory(
  item: ListedItem,
  file: SearchFile,
  catalog: ItemCatalogState,
): string | undefined {
  if (item.category !== DIAGRAM) return undefined;
  const index = file.items.findIndex((entry) => entry.nameStringId === item.nameStringId);
  const product =
    index < 0 ? undefined : file.items.find((entry) => entry.crafted?.includes(index));
  if (product?.category !== undefined || catalog._tag !== "ready") return product?.category;
  const diagrams = new Set(
    catalog.catalog.items
      .filter((each) => each.category === DIAGRAM && each.nameStringId === item.nameStringId)
      .map((each) => each.id),
  );
  return catalog.catalog.items.find((each) => each.craftedBy?.some((id) => diagrams.has(id)))
    ?.category;
}

function BrowseTip(props: {
  readonly words: RowWords;
  readonly item: ListedItem;
  readonly gear: GearRow | undefined;
  readonly saved?: SavedCopy & { readonly item: ItemId };
}): ReactNode {
  const { value: level } = useAtomValue(levelAtom);
  const { file } = props.words;
  const catalog = useItemCatalog(true);
  const loot = successOf(useDataAtom(lootAtom));
  const strings =
    catalog._tag === "ready"
      ? withCatalogStrings(props.words.strings, catalog.strings)
      : props.words.strings;
  const { item } = props;
  const index =
    props.gear || level === null
      ? -1
      : file.items.findIndex((entry) => entry.nameStringId === item.nameStringId);
  const entry = file.items[index];
  const gear =
    props.gear ??
    (entry && level !== null ? rankedRow(file.items, entry, index, level) : undefined);
  const matches = (other: { readonly nameStringId?: StringId; readonly category: string }) =>
    other.nameStringId === item.nameStringId &&
    (!item.category || other.category === item.category);
  const listed = catalog._tag === "ready" ? catalog.catalog.items.filter(matches) : [];
  const definitions = listed.length ? listed : (loot?.items.filter(matches) ?? []);
  const required = gear?.required;
  const definition =
    listed.find(
      (d) =>
        d.quality === item.quality &&
        required &&
        d.level !== undefined &&
        d.level <= required.max &&
        (d.levelMax ?? d.level) >= required.min,
    ) ??
    definitions.find((d) => d.quality === item.quality) ??
    definitions[0];
  if (props.saved) {
    const id = props.saved.item;
    const worn =
      (catalog._tag === "ready"
        ? catalog.catalog.items.find((each) => each.id === id)
        : undefined) ?? loot?.items.find((each) => each.id === id);
    return (
      <ItemTip
        id={id}
        item={worn}
        strings={strings}
        saved={props.saved}
        against={{ id: definition?.id, gear }}
        secondary
      />
    );
  }
  return (
    <ItemTip
      id={definition?.id}
      item={definition ? { ...item, ...definition } : item}
      strings={strings}
      gear={gear}
      span={item}
    />
  );
}

export function BrowseRowButton(props: {
  readonly item: ListedItem;
  readonly catalog?: boolean;
  readonly mapped?: boolean;
  readonly name: string;
  readonly rowName: RowName;
  readonly words: RowWords;
  readonly gear?: GearRow | undefined;
  readonly dim?: boolean;
  readonly badges: ReadonlyArray<string>;
  readonly current: boolean;
  readonly onChoose: (name: StringId) => void;
  readonly children: ReactNode;
}): ReactNode {
  const { item, name, rowName, words, gear } = props;
  const { t } = words;
  const catalog = useItemCatalog(item.category === DIAGRAM && props.catalog === true);
  const category = craftedCategory(item, words.file, catalog) ?? item.category;
  const worn = useAtomValue(equippedAtom(category ?? ""));
  const badgesId = useId();
  const detailId = useId();
  const markId = useId();
  const scale = props.catalog ? entryAutoLevel(item) : autoLevelOf(words.file, item.nameStringId);
  const distinction = distinctionLine(rowName.distinction, words, true);
  const title = distinction ? t("items.browse.distinctName", { name, distinction }) : name;
  const where = useWhereElse(props.current ? item.nameStringId : undefined, title, words);
  const description = [
    scale && markId,
    gear && detailId,
    props.badges.length > 0 && badgesId,
    where?.id,
  ]
    .filter(Boolean)
    .join(" ");
  const row = (
    <ItemPopover
      label={
        props.mapped
          ? t("items.set.details", { name: title })
          : props.catalog
            ? t("items.browse.catalogDetails", { name: title })
            : t("items.dialog", { name: title })
      }
      name={name}
      nameStringId={item.nameStringId}
      tip={<BrowseTip item={item} words={words} gear={gear} />}
      comparison={worn && <BrowseTip item={item} gear={gear} saved={worn} words={words} />}
      selection={{
        label: chooseLabel(
          props.mapped ? "set" : props.catalog ? "catalog" : "map",
          name,
          rowName,
          words,
        ),
        current: props.current,
        description: description || undefined,
        dim: !!props.dim,
        choose: () => props.onChoose(item.nameStringId),
      }}
    >
      <ItemIcon icon={item.icon} />
      <span className="grid min-w-0">
        <span className="flex items-center">
          <span
            className={`${props.mapped ? LINE_TEXT : "w3-type-row"} ${QUALITY.get(item.quality ?? 1) ?? ""} ${scale ? MARKED_NAME : ""}`}
          >
            {name}
          </span>
          <AutoLevelMark level={scale} id={markId} squeeze />
        </span>
        <span id={detailId}>{props.children}</span>
        {props.badges.length === 0 ? null : (
          <span id={badgesId} className="text-w3-quest w3-type-counter">
            {props.badges.join(" · ")}
          </span>
        )}
      </span>
    </ItemPopover>
  );
  if (!where) return row;
  return (
    <>
      {row}
      {where.line}
    </>
  );
}
