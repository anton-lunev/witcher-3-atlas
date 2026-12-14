import { lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import type { StringId, StringsFile } from "../data/schema.ts";
import type { GearRow } from "./gear-for-level.ts";
import { useItemCatalog } from "./useItemCatalog.ts";
import type { RowName } from "./row-names.ts";
import type { TFunction } from "i18next";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import { formatNumber } from "../i18n/numbers.ts";
import { SUB_TEXT } from "../ui/classes.ts";
import { ItemIcon, type ItemLook, ItemPopover, ItemTip, QUALITY } from "../ui/ItemList.tsx";
import type { CatalogRow } from "./catalog-browse.ts";
import { type LootWays, creatureCount, withoutQuestLoot } from "./loot-ways.ts";
import { chooseLabel, distinctionLine, levelText, type RowWords } from "./row-label.ts";
import type { RegionTotal } from "./sources.ts";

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

interface ListedItem extends ItemLook {
  readonly nameStringId: StringId;
}

// Search rows group definitions by name. Resolve the hovered row only, including crafted items
// that only the catalogue names.
function BrowseTip(props: {
  readonly item: ListedItem;
  readonly strings: StringsFile | undefined;
  readonly gear: GearRow | undefined;
}): ReactNode {
  const { item } = props;
  const catalog = useItemCatalog(true);
  const loot = successOf(useDataAtom(lootAtom));
  const matches = (other: { readonly nameStringId?: StringId; readonly category: string }) =>
    other.nameStringId === item.nameStringId &&
    (!item.category || other.category === item.category);
  const listed = catalog._tag === "ready" ? catalog.catalog.items.filter(matches) : [];
  const definitions = listed.length ? listed : (loot?.items.filter(matches) ?? []);
  const required = props.gear?.required;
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
  return (
    <ItemTip
      id={definition?.id}
      item={definition ? { ...item, ...definition } : item}
      strings={props.strings}
      gear={props.gear}
    />
  );
}

export function BrowseRowButton(props: {
  readonly item: ListedItem;
  readonly catalog?: boolean;
  readonly name: string;
  readonly rowName: RowName;
  readonly words: RowWords;
  readonly gear?: GearRow | undefined;
  readonly comparison?: ReactNode;
  readonly dim?: boolean;
  readonly badges: ReadonlyArray<string>;
  readonly current: boolean;
  readonly onChoose: (name: StringId) => void;
  readonly children: ReactNode;
}): ReactNode {
  const { item, name, rowName, words, gear } = props;
  const { t } = words;
  const badgesId = useId();
  const detailId = useId();
  const distinction = distinctionLine(rowName.distinction, words, true);
  const title = distinction ? t("items.browse.distinctName", { name, distinction }) : name;
  const description = [gear && detailId, props.badges.length > 0 && badgesId]
    .filter(Boolean)
    .join(" ");
  return (
    <ItemPopover
      label={
        props.catalog
          ? t("items.browse.catalogDetails", { name: title })
          : t("items.dialog", { name: title })
      }
      name={name}
      nameStringId={item.nameStringId}
      tip={<BrowseTip item={item} strings={words.strings} gear={gear} />}
      comparison={props.comparison}
      selection={{
        label: chooseLabel(props.catalog ? "catalog" : "map", name, rowName, words),
        current: props.current,
        description: description || undefined,
        dim: !!props.dim,
        choose: () => props.onChoose(item.nameStringId),
      }}
    >
      <ItemIcon icon={item.icon} />
      <span className="grid min-w-0">
        <span className={`w3-type-row ${QUALITY.get(item.quality ?? 1) ?? ""}`}>{name}</span>
        <span id={detailId}>{props.children}</span>
        {props.badges.length === 0 ? null : (
          <span id={badgesId} className="text-w3-quest w3-type-counter">
            {props.badges.join(" · ")}
          </span>
        )}
      </span>
    </ItemPopover>
  );
}
