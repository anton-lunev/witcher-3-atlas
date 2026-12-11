import { Button } from "@ui-sdk/react/button";
import type { TFunction } from "i18next";
import { type ReactNode, useId } from "react";
import { useTranslation } from "react-i18next";
import type { StringId } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { ItemIcon, QUALITY } from "../ui/ItemList.tsx";
import type { CatalogRow } from "./catalog-browse.ts";
import { type LootWays, creatureCount } from "./loot-ways.ts";
import type { RegionTotal } from "./sources.ts";

export const ROW_SUB = "text-w3-sub";
export const ROW_BUTTON =
  "w3-sel-map flex min-h-11 w-full [contain-intrinsic-size:auto_3rem] [content-visibility:auto] min-w-0 cursor-pointer items-center gap-2 px-1 py-0.5 text-start transition-colors ease-out odd:bg-w3-row hover:bg-w3-row-hover aria-[current=true]:bg-w3-row-pressed";

// The hook's own type runs too deep for the compiler with this many keys.
type T = TFunction;

export function levelText(
  item: { readonly level?: number | undefined; readonly levelMax?: number | undefined },
  t: T,
  language: string,
): string {
  if (item.level === undefined) return "";
  if (item.levelMax === undefined)
    return t("items.browse.level", { level: formatNumber(item.level, language) });
  return t("items.browse.levelRange", {
    from: formatNumber(item.level, language),
    to: formatNumber(item.levelMax, language),
  });
}

// A Gwent card's places summed over the regions, for a catalogue row of its name.
export type CardTotal = Pick<RegionTotal, "won" | "sold" | "found" | "random">;

// "No place on the map · Dropped by 9 · Crafted from 2", "No known source": a catalogue row says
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
      | "items.browse.kind.won"
      | "items.browse.kind.sold"
      | "items.browse.kind.found",
    value: number,
  ) => (value === 0 ? [] : [t(key, { formatted: formatNumber(value, language) })]);
  if (card !== undefined && card.won + card.sold + card.found + card.random > 0)
    return [
      ...count("items.browse.kind.won", card.won),
      ...count("items.browse.kind.sold", card.sold),
      ...count("items.browse.kind.found", card.found),
      ...(card.random > 0 ? [t("items.browse.kind.random")] : []),
    ];
  const rewards = entry.rewardOf.length;
  // A quest whose loot already holds the item is said once, as quest loot.
  const notLoot = (quests: CatalogRow["entry"]["givenBy"]) =>
    quests.filter((quest) => !ways?.quests.some((each) => each.id === quest.id)).length;
  const given = notLoot(entry.givenBy);
  // A quest that puts it in a container counts as placing it, as the catalogue's do.
  const placed =
    notLoot(entry.placedBy) +
    (ways?.placed.filter((quest) => !entry.placedBy.some((each) => each.id === quest.id)).length ??
      0);
  const plural = (key: "items.browse.kind.given" | "items.browse.kind.placed", value: number) =>
    value === 0 ? [] : [t(key, { count: value, formatted: formatNumber(value, language) })];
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
    ...(rewards === 0
      ? []
      : [
          t("items.browse.kind.reward", {
            count: rewards,
            formatted: formatNumber(rewards, language),
          }),
        ]),
    ...plural("items.browse.kind.given", given),
    ...plural("items.browse.kind.placed", placed),
    ...(entry.account ? [t("items.browse.kind.account")] : []),
  ];
  if (how.length > 0) return [t("items.browse.kind.noPlace"), ...how];
  // Until the loot file says how, no row claims that nothing gives it.
  if (ways === undefined) return [t("items.browse.kind.noPlace")];
  return [entry.notGiven ? t("items.browse.kind.notGiven") : t("items.browse.kind.noSource")];
}

export function CatalogRowButton(props: {
  readonly row: CatalogRow;
  readonly ways: LootWays | undefined;
  readonly card?: CardTotal | undefined;
  // Where the chosen save holds the item, as the map rows say it.
  readonly badges: ReadonlyArray<string>;
  readonly current: boolean;
  readonly onChoose: (name: StringId) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const badgesId = useId();
  const { entry, name } = props.row;
  const facts = [
    levelText(entry, t, i18n.language),
    ...catalogFacts(props.row, props.ways, props.card, t, i18n.language),
  ];
  return (
    <Button
      aria-label={t("items.browse.chooseCatalog", { name })}
      aria-current={props.current ? "true" : undefined}
      aria-describedby={props.badges.length === 0 ? undefined : badgesId}
      onClick={() => props.onChoose(entry.nameStringId)}
      className={ROW_BUTTON}
    >
      <ItemIcon icon={entry.icon} />
      <span className="grid min-w-0">
        <span className={`truncate w3-type-row ${QUALITY.get(entry.quality ?? 1) ?? ""}`}>
          {name}
        </span>
        <span className={`truncate ${ROW_SUB}`}>
          {facts.filter((fact) => fact !== "").join(" · ")}
        </span>
        {props.badges.length === 0 ? null : (
          <span id={badgesId} className="truncate text-w3-quest w3-type-counter">
            {props.badges.join(" · ")}
          </span>
        )}
      </span>
    </Button>
  );
}
