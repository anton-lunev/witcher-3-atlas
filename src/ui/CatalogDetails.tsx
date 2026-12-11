import type { TFunction } from "i18next";
import { Button } from "@ui-sdk/react/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "@ui-sdk/react/input";
import { isSettledFailure, lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import { fold } from "../search/normalize.ts";
import type { ContainerDetails } from "../data/catalog.ts";
import { merchantPosition } from "../data/catalog.ts";
import { contentsOf, lootIndex } from "../data/loot-contents.ts";
import type {
  CountRange,
  ItemId,
  LootEntry,
  LootFile,
  Merchant,
  MerchantPhase,
  MerchantsFile,
  StringsFile,
} from "../data/schema.ts";
import { itemName, pinTypeLookup, plainGameText, textOf } from "../data/names.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { formatNumber } from "../i18n/numbers.ts";
import { CONTROL, FIELD_FRAME, FILTER_INPUT } from "./classes.ts";
import { ExpanderArrow } from "./ExpanderArrow.tsx";
import {
  ItemLine,
  ItemTipsProvider,
  LINE_TEXT,
  type LineContext,
  lineContexts,
  type TipItem,
} from "./ItemList.tsx";

const merchantPinType = pinTypeLookup<MerchantsFile["pinTypes"][number]>();
const ENTRY_LIMIT = 10;

export const CATALOG_ACTION = `${CONTROL} w3-sel-map relative flex w-full cursor-pointer items-center px-2 pt-px text-start transition-colors ease-out focus-visible:after:visible`;
const HEADING = "text-w3-title w3-type-counter";
// A divided block: one block gap above its line and below it, its heading 4 px over its content (§9.6).
const SECTION = "grid gap-w3-heading border-t border-w3-frame pt-w3-block";

function useRange() {
  const { t, i18n } = useTranslation();
  const number = (value: number) => formatNumber(value, i18n.language);
  return ({ min, max }: CountRange): string =>
    min === max ? number(min) : t("catalog.range", { min: number(min), max: number(max) });
}

export function Entries(props: {
  readonly entries: ReadonlyArray<LootEntry>;
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly section: string;
  readonly contexts: ReadonlyArray<LineContext> | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const range = useRange();
  const [all, setAll] = useState(false);
  // Ruling 8: a long pool shows its first entries and expands in place (docs/ui.md §6.8).
  const shown = all ? props.entries : props.entries.slice(0, ENTRY_LIMIT);
  const rest = props.entries.length - shown.length;
  return (
    <ul className="grid">
      {shown.map((entry, index) => (
        <ItemLine
          key={`${entry.item}/${index}`}
          id={entry.item}
          item={props.items.get(entry.item)}
          loot={props.loot}
          strings={props.strings}
          section={props.section}
          context={props.contexts?.[index]}
        >
          <span className={`${LINE_TEXT} text-w3-sub tabular-nums`}>
            {t("catalog.quantity", { number: range(entry.quantity) })}
          </span>
          {entry.minLevel === undefined ? null : (
            <span className={`${LINE_TEXT} text-w3-sub`}>
              {t("catalog.minLevel", { level: formatNumber(entry.minLevel, i18n.language) })}
            </span>
          )}
          {entry.maxLevel === undefined ? null : (
            <span className={`${LINE_TEXT} text-w3-sub`}>
              {t("catalog.maxLevel", { level: formatNumber(entry.maxLevel, i18n.language) })}
            </span>
          )}
        </ItemLine>
      ))}
      {rest === 0 ? null : (
        <li className="pt-1">
          <Button
            className={CATALOG_ACTION}
            aria-label={t("catalog.moreEntriesIn", {
              count: rest,
              formatted: formatNumber(rest, i18n.language),
              section: props.section,
            })}
            onClick={() => setAll(true)}
          >
            {t("catalog.moreEntries", {
              count: rest,
              formatted: formatNumber(rest, i18n.language),
            })}
          </Button>
        </li>
      )}
    </ul>
  );
}

// Its heading sticks under the card's title while the group's rows scroll; the solid fill keeps
// the rows from showing through.
function Group(props: { readonly heading: string; readonly children: ReactNode }): ReactNode {
  return (
    <div>
      <h5 className={`${HEADING} w3-list-icon-heading sticky top-0 z-1 bg-w3-panel-solid py-1`}>
        {props.heading}
      </h5>
      {props.children}
    </div>
  );
}

export function ContainerContents(props: {
  readonly details: ContainerDetails | undefined;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly failed: boolean;
}): ReactNode {
  const { t } = useTranslation();
  const range = useRange();
  const { items, tables } = lootIndex(props.loot);
  const container = props.details?.container;
  const list =
    props.loot === undefined || props.details === undefined
      ? undefined
      : contentsOf(props.details, tables);
  const hasPossible = list !== undefined && (list.possible.length !== 0 || list.pools.length !== 0);
  const poolSection = (rolls: CountRange) => t("catalog.rolls", { number: range(rolls) });
  const quests = new Map((props.loot?.quests ?? []).map((quest) => [quest.id, quest]));
  // docs/ui.md section 6.8: what a quest puts here, under its quest's title when the atlas names it.
  const titled = (list?.placed ?? []).map(({ quest, entries }) => {
    const raw =
      quest === undefined ? undefined : textOf(props.strings, quests.get(quest)?.titleStringId);
    const title = raw === undefined ? undefined : plainGameText(raw);
    return {
      quest,
      title,
      entries,
      section:
        quest === undefined
          ? t("catalog.placed")
          : t("catalog.placedDuring", { quest: title ?? t("gwent.unnamedQuest") }),
    };
  });
  // Quests without a title read alike, so each of them is numbered.
  const placed = titled.map((group, index) => {
    const same = titled.filter((each) => each.section === group.section);
    return same.length === 1
      ? group
      : {
          ...group,
          section: t("quests.numbered", {
            name: group.section,
            number: titled.slice(0, index + 1).filter((each) => each.section === group.section)
              .length,
          }),
        };
  });
  const groups =
    list === undefined
      ? []
      : [
          ...placed.map(({ section, entries }) => ({ section, entries })),
          { section: t("catalog.always"), entries: list.guaranteed },
          ...list.pools.map((pool) => ({
            section: poolSection(pool.rolls),
            entries: pool.entries,
          })),
          { section: t("catalog.may"), entries: list.possible },
        ];
  const contexts = lineContexts(
    groups.map(({ section, entries }) => ({ section, ids: entries.map(({ item }) => item) })),
    items,
    props.strings,
  );

  return (
    <ItemTipsProvider>
      <section aria-label={t("catalog.contents")} className={SECTION}>
        <h4 className={`${HEADING} w3-list-icon-heading`}>{t("catalog.contents")}</h4>
        {container?.badges === undefined ? null : (
          <ul className="flex flex-wrap gap-2">
            {container.badges.map((badge) => (
              <li key={badge} className="border border-w3-frame bg-w3-row px-2 text-w3-quest">
                {badge === "quest" ? t("catalog.quest") : t("catalog.relic")}
              </li>
            ))}
          </ul>
        )}
        {container?.flags?.includes("hidden-at-start") === true ? (
          <p className="text-w3-sub">{t("catalog.later")}</p>
        ) : null}
        {list === undefined ? (
          <p role="status">{props.failed ? t("catalog.unavailable") : t("catalog.loading")}</p>
        ) : null}
        {list !== undefined &&
        list.guaranteed.length === 0 &&
        !hasPossible &&
        placed.length === 0 ? (
          <p>{t("catalog.empty")}</p>
        ) : null}
        {placed.map((group, index) => (
          <Group key={group.quest ?? ""} heading={t("catalog.placed")}>
            {group.quest === undefined ? null : (
              <div className="grid pb-1">
                <QuestLink quest={group.quest} title={group.title} owner={group.section} />
              </div>
            )}
            <Entries
              entries={group.entries}
              items={items}
              loot={props.loot}
              strings={props.strings}
              section={group.section}
              contexts={contexts[index]}
            />
          </Group>
        ))}
        {list !== undefined && list.guaranteed.length !== 0 ? (
          <Group heading={t("catalog.always")}>
            <Entries
              entries={list.guaranteed}
              items={items}
              loot={props.loot}
              strings={props.strings}
              section={t("catalog.always")}
              contexts={contexts[placed.length]}
            />
          </Group>
        ) : null}
        {list?.pools.map((pool, index) => (
          <Group key={pool.id} heading={poolSection(pool.rolls)}>
            <Entries
              entries={pool.entries}
              items={items}
              loot={props.loot}
              strings={props.strings}
              section={poolSection(pool.rolls)}
              contexts={contexts[placed.length + index + 1]}
            />
          </Group>
        ))}
        {list === undefined || list.possible.length === 0 ? null : (
          <Group heading={t("catalog.may")}>
            <Entries
              entries={list.possible}
              items={items}
              loot={props.loot}
              strings={props.strings}
              section={t("catalog.may")}
              contexts={contexts.at(-1)}
            />
          </Group>
        )}
      </section>
    </ItemTipsProvider>
  );
}

// One sentence for when the merchant stands here: by day or night, from a new game or later.
const WHEN: Record<
  MerchantPhase["availability"],
  Record<"day" | "night" | "any", (t: TFunction) => string>
> = {
  "new-game": {
    day: (t) => t("catalog.when.dayFromStart"),
    night: (t) => t("catalog.when.nightFromStart"),
    any: (t) => t("catalog.when.fromStart"),
  },
  story: {
    day: (t) => t("catalog.when.dayLater"),
    night: (t) => t("catalog.when.nightLater"),
    any: (t) => t("catalog.when.later"),
  },
};

const scheduleOf = ({ location }: MerchantPhase): "day" | "night" | "any" =>
  location._tag === "ActionPoint" ? location.schedule : "any";

function MerchantPosition(props: {
  readonly phase: MerchantPhase;
  readonly label: string;
  readonly show: (() => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const { phase, label } = props;
  const at = merchantPosition(phase.location);
  // docs/ui.md §6.8: no coordinates or story conditions; they are raw data and can spoil quests.
  return (
    <div className="grid gap-w3-heading">
      <h5 className={HEADING}>{label}</h5>
      {at === undefined ? <p>{t("catalog.unplaced")}</p> : null}
      {at === undefined ? null : <p>{WHEN[phase.availability][scheduleOf(phase)](t)}</p>}
      {props.show === undefined ? null : (
        <Button className={CATALOG_ACTION} onClick={props.show}>
          {t("catalog.onMap", { name: label })}
        </Button>
      )}
    </div>
  );
}

export function MerchantDetails(props: {
  readonly merchant: Merchant;
  readonly phaseNumber: number;
  readonly kind: string;
  readonly merchants: MerchantsFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly onPosition: (position: number) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { merchant } = props;
  // A craft the game names on its trader pins takes that name ("Runewright"), else the atlas's.
  const pinName = (pinType: string) => {
    const id = merchantPinType(props.merchants?.pinTypes, pinType)?.nameStringId;
    const text = textOf(props.strings, id);
    return text === undefined ? undefined : plainGameText(text);
  };
  const funds = {
    Avg: t("catalog.fundType.Avg"),
    Broke: t("catalog.fundType.Broke"),
    Poor: t("catalog.fundType.Poor"),
    Rich: t("catalog.fundType.Rich"),
    RichQuickStart: t("catalog.fundType.RichQuickStart"),
    Unlimited: t("catalog.fundType.Unlimited"),
  };
  const types = {
    Armorer: pinName("Armorer") ?? t("catalog.craftsmanType.Armorer"),
    Crafter: t("catalog.craftsmanType.Crafter"),
    Enchanter: pinName("Enchanter") ?? t("catalog.craftsmanType.Enchanter"),
    Smith: pinName("Blacksmith") ?? t("catalog.craftsmanType.Smith"),
    Undefined: t("catalog.craftsmanType.Undefined"),
  };
  const levels = {
    ArchMaster: t("catalog.craftsman.ArchMaster"),
    GrandMaster: t("catalog.craftsman.GrandMaster"),
    Journeyman: t("catalog.craftsman.Journeyman"),
    Master: t("catalog.craftsman.Master"),
    Undefined: t("catalog.craftsman.Undefined"),
  };
  return (
    <div className="grid gap-w3-block">
      <div className="grid gap-w3-heading">
        <p className="text-w3-title">{props.kind}</p>
        <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
          {merchant.craftsman.length === 0 ? null : (
            <>
              <dt className="text-w3-sub">{t("catalog.craftsmanLevel")}</dt>
              <dd>
                <ul>
                  {merchant.craftsman.map(({ type, level }) => (
                    <li key={type}>
                      {t("catalog.craftsmanEntry", { type: types[type], level: levels[level] })}
                    </li>
                  ))}
                </ul>
              </dd>
            </>
          )}
          <dt className="text-w3-sub">{t("catalog.funds")}</dt>
          <dd>{funds[merchant.funds]}</dd>
        </dl>
      </div>
      <div className={SECTION}>
        <MerchantPosition
          phase={merchant}
          label={t("catalog.defaultPosition")}
          show={
            props.phaseNumber === 0 || merchantPosition(merchant.location) === undefined
              ? undefined
              : () => props.onPosition(0)
          }
        />
        {merchant.alternatives.length === 0 ? null : (
          <Collapsible>
            <CollapsibleTrigger className={CATALOG_ACTION}>
              {t("catalog.alternatives")}
              <ExpanderArrow />
            </CollapsibleTrigger>
            <CollapsiblePanel className="grid gap-w3-block pt-w3-heading">
              {merchant.alternatives.map((phase, index) => (
                <MerchantPosition
                  key={index}
                  phase={phase}
                  label={t("catalog.phase", { number: formatNumber(index + 1, i18n.language) })}
                  show={
                    merchantPosition(phase.location) === undefined
                      ? undefined
                      : () => props.onPosition(index + 1)
                  }
                />
              ))}
            </CollapsiblePanel>
          </Collapsible>
        )}
      </div>
      <section aria-label={t("catalog.stock")} className={SECTION}>
        <h5 className={`${HEADING} w3-list-icon-heading`}>{t("catalog.stock")}</h5>
        {merchant.stock.length === 0 ? (
          <p>{t("catalog.empty")}</p>
        ) : (
          <MerchantStock merchant={merchant} strings={props.strings} />
        )}
      </section>
    </div>
  );
}

// The stock's groups, by the item's category, in the order a buyer looks for them (docs/ui.md §6.8).
const STOCK_GROUPS = [
  ["diagrams", ["crafting_schematic"]],
  ["formulae", ["alchemy_recipe"]],
  ["weapons", ["steelsword", "silversword", "crossbow", "bolt"]],
  ["armour", ["armor", "boots", "pants", "gloves", "mask"]],
  ["upgrades", ["upgrade"]],
  ["components", ["crafting_ingredient"]],
  ["alchemy", ["alchemy_ingredient"]],
  ["potions", ["potion"]],
  ["food", ["edibles"]],
  ["books", ["book"]],
  ["gwent", ["gwint"]],
  ["horse", ["horse_saddle", "horse_blinder", "horse_bag"]],
] as const;
type StockGroup = (typeof STOCK_GROUPS)[number][0] | "other";
const GROUP_OF = new Map<string, StockGroup>(
  STOCK_GROUPS.flatMap(([group, categories]) => categories.map((category) => [category, group])),
);

function MerchantStock(props: {
  readonly merchant: Merchant;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const [query, setQuery] = useState("");
  const result = useDataAtom(lootAtom);
  const loot = successOf(result);
  const { items, tables } = lootIndex(loot);
  const groupNames: Readonly<Record<StockGroup, string>> = {
    diagrams: t("catalog.stockGroup.diagrams"),
    formulae: t("catalog.stockGroup.formulae"),
    weapons: t("catalog.stockGroup.weapons"),
    armour: t("catalog.stockGroup.armour"),
    upgrades: t("catalog.stockGroup.upgrades"),
    components: t("catalog.stockGroup.components"),
    alchemy: t("catalog.stockGroup.alchemy"),
    potions: t("catalog.stockGroup.potions"),
    food: t("catalog.stockGroup.food"),
    books: t("catalog.stockGroup.books"),
    gwent: t("catalog.stockGroup.gwent"),
    horse: t("catalog.stockGroup.horse"),
    other: t("catalog.stockGroup.other"),
  };
  const stock = [
    ...new Set(
      props.merchant.stock.flatMap((id) => tables.get(id)?.entries.map(({ item }) => item) ?? []),
    ),
  ];
  if (loot === undefined) {
    return (
      <p role="status">
        {isSettledFailure(result) ? t("catalog.unavailable") : t("catalog.loading")}
      </p>
    );
  }
  if (stock.length === 0) return <p>{t("catalog.empty")}</p>;
  const nameOf = (id: ItemId) => itemName(props.strings, items.get(id));
  const wanted = fold(query.trim());
  const shown = wanted === "" ? stock : stock.filter((id) => fold(nameOf(id)).includes(wanted));
  const groups = [...STOCK_GROUPS.map(([group]) => group), "other" as const].flatMap((group) => {
    const ids = shown.filter(
      (id) => (GROUP_OF.get(items.get(id)?.category ?? "") ?? "other") === group,
    );
    return ids.length === 0 ? [] : [{ group, ids, section: groupNames[group] }];
  });
  const contexts = lineContexts(
    groups.map(({ section, ids }) => ({ section, ids })),
    items,
    props.strings,
  );
  return (
    <ItemTipsProvider stock>
      <div className="grid gap-1">
        <div className={FIELD_FRAME}>
          <Input
            type="search"
            value={query}
            onValueChange={(value) => setQuery(value)}
            aria-label={t("catalog.stockFilter")}
            placeholder={t("catalog.stockFilterPlaceholder")}
            className={FILTER_INPUT}
          />
        </div>
        {groups.length === 0 ? <p>{t("catalog.stockNone")}</p> : null}
        {groups.map(({ group, ids, section }, index) => (
          // A filter opens every group it finds something in; otherwise the groups start closed.
          <Collapsible key={`${group}/${wanted === "" ? "" : "found"}`} defaultOpen={wanted !== ""}>
            {/* The name stays the group's while a filter changes the count (docs/ui.md §6.8). */}
            {/* An open group's row stays under the card's title while its rows scroll; the solid fill stops them showing through. */}
            <div className="sticky top-0 z-1 bg-w3-panel-solid">
              <CollapsibleTrigger
                className={`${CATALOG_ACTION} ps-[calc(--spacing(12)-var(--w3-line))]`}
                aria-description={t("catalog.stockGroupItems", {
                  count: ids.length,
                  number: formatNumber(ids.length, i18n.language),
                })}
              >
                <span className="flex gap-1">
                  <span>{section}</span>
                  <span aria-hidden="true">
                    {t("catalog.stockGroupNumber", {
                      number: formatNumber(ids.length, i18n.language),
                    })}
                  </span>
                </span>
                <ExpanderArrow />
              </CollapsibleTrigger>
            </div>
            <CollapsiblePanel className="pt-1">
              <ul className="grid">
                {ids.map((item, row) => (
                  <ItemLine
                    key={item}
                    id={item}
                    item={items.get(item)}
                    loot={loot}
                    strings={props.strings}
                    section={section}
                    context={contexts[index]?.[row]}
                  />
                ))}
              </ul>
            </CollapsiblePanel>
          </Collapsible>
        ))}
      </div>
    </ItemTipsProvider>
  );
}
