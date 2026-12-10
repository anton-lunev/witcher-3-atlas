import { Button } from "@ui-sdk/react/button";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { isSettledFailure, lootAtom, successOf, useDataAtom } from "../data/atlas-data.ts";
import type { ContainerDetails } from "../data/catalog.ts";
import { merchantPosition } from "../data/catalog.ts";
import { contentsOf, lootIndex } from "../data/loot-contents.ts";
import type {
  CountRange,
  LootEntry,
  LootFile,
  Merchant,
  MerchantCondition,
  MerchantPhase,
  StringsFile,
} from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { FILTER_CONTROL } from "./FilterRow.tsx";
import { ItemLine, ItemTipsProvider, type LineContext, lineContexts } from "./ItemList.tsx";

export const CATALOG_ACTION = `${FILTER_CONTROL} w3-sel-map relative min-h-8.75 w-full border border-w3-frame px-2 py-1 text-start text-w3-body w3-type-counter`;
const HEADING = "font-medium text-w3-title w3-type-counter";
const SECTION = "grid gap-1 border-t border-w3-frame pt-2";

function useRange() {
  const { t, i18n } = useTranslation();
  const number = (value: number) => formatNumber(value, i18n.language);
  return ({ min, max }: CountRange): string =>
    min === max ? number(min) : t("catalog.range", { min: number(min), max: number(max) });
}

function Entries(props: {
  readonly entries: ReadonlyArray<LootEntry>;
  readonly items: ReturnType<typeof lootIndex>["items"];
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly section: string;
  readonly contexts: ReadonlyArray<LineContext> | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const range = useRange();
  return (
    <ul className="grid gap-1">
      {props.entries.map((entry, index) => (
        <ItemLine
          key={`${entry.item}/${index}`}
          id={entry.item}
          item={props.items.get(entry.item)}
          loot={props.loot}
          strings={props.strings}
          section={props.section}
          context={props.contexts?.[index]}
        >
          <span className="text-w3-sub tabular-nums">
            {t("catalog.quantity", { number: range(entry.quantity) })}
          </span>
          {entry.minLevel === undefined ? null : (
            <span className="text-w3-sub">
              {t("catalog.minLevel", { level: formatNumber(entry.minLevel, i18n.language) })}
            </span>
          )}
          {entry.maxLevel === undefined ? null : (
            <span className="text-w3-sub">
              {t("catalog.maxLevel", { level: formatNumber(entry.maxLevel, i18n.language) })}
            </span>
          )}
        </ItemLine>
      ))}
    </ul>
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
  const groups =
    list === undefined
      ? []
      : [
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
        <h4 className={HEADING}>{t("catalog.contents")}</h4>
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
        {list !== undefined && list.guaranteed.length === 0 && !hasPossible ? (
          <p>{t("catalog.empty")}</p>
        ) : null}
        {list !== undefined && list.guaranteed.length !== 0 ? (
          <div className="space-y-1">
            <h5 className={HEADING}>{t("catalog.always")}</h5>
            <Entries
              entries={list.guaranteed}
              items={items}
              loot={props.loot}
              strings={props.strings}
              section={t("catalog.always")}
              contexts={contexts[0]}
            />
          </div>
        ) : null}
        {list !== undefined && hasPossible ? (
          <Collapsible>
            <CollapsibleTrigger className={CATALOG_ACTION}>
              {t("catalog.otherContents")}
            </CollapsibleTrigger>
            <CollapsiblePanel className="grid gap-2 pt-1">
              {list.pools.map((pool, index) => (
                <div key={pool.id}>
                  <h5 className={HEADING}>{poolSection(pool.rolls)}</h5>
                  <Entries
                    entries={pool.entries}
                    items={items}
                    loot={props.loot}
                    strings={props.strings}
                    section={poolSection(pool.rolls)}
                    contexts={contexts[index + 1]}
                  />
                </div>
              ))}
              {list.possible.length === 0 ? null : (
                <div>
                  <h5 className={HEADING}>{t("catalog.may")}</h5>
                  <Entries
                    entries={list.possible}
                    items={items}
                    loot={props.loot}
                    strings={props.strings}
                    section={t("catalog.may")}
                    contexts={contexts.at(-1)}
                  />
                </div>
              )}
            </CollapsiblePanel>
          </Collapsible>
        ) : null}
      </section>
    </ItemTipsProvider>
  );
}

function useConditionText(): (condition: MerchantCondition) => string {
  const { t, i18n } = useTranslation();
  return (condition) => {
    switch (condition._tag) {
      case "Fact":
        return t("catalog.fact", {
          name: condition.fact,
          operator: condition.operator,
          value: formatNumber(condition.value, i18n.language),
        });
      case "StoryPhase":
        return t("catalog.story", { name: condition.phase });
      case "EncounterPhase":
        return condition.phase === undefined
          ? t("catalog.encounterUnnamed")
          : t("catalog.encounter", { name: condition.phase });
      case "CreatureGroup":
        return t("catalog.creatureGroup", { name: condition.group });
      case "HiddenLayer":
        return t("catalog.hiddenLayer", { name: condition.layer });
      case "DisabledEncounter":
        return t("catalog.disabledEncounter");
      case "Other":
        return t("catalog.condition", { name: condition.className });
    }
  };
}

function MerchantPosition(props: {
  readonly phase: MerchantPhase;
  readonly label: string;
  readonly show: (() => void) | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const conditionText = useConditionText();
  const { phase, label } = props;
  const at = merchantPosition(phase.location);
  return (
    <div className="grid gap-1">
      <h5 className={HEADING}>{label}</h5>
      {at === undefined ? (
        <p>{t("catalog.unplaced")}</p>
      ) : (
        <p className="flex flex-wrap gap-x-2 text-w3-sub tabular-nums">
          {t("catalog.position", {
            x: formatNumber(at.x, i18n.language),
            y: formatNumber(at.y, i18n.language),
          })}
          {phase.location._tag === "ActionPoint" ? (
            <span>{phase.location.schedule === "day" ? t("catalog.day") : t("catalog.night")}</span>
          ) : null}
        </p>
      )}
      {phase.availability === "new-game" ? <p>{t("catalog.availability")}</p> : null}
      {phase.conditions.length === 0 ? null : (
        <ul className="text-w3-sub">
          {phase.conditions.map((condition, index) => (
            <li key={index} className="wrap-anywhere">
              {conditionText(condition)}
            </li>
          ))}
        </ul>
      )}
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
  readonly strings: StringsFile | undefined;
  readonly onPosition: (position: number) => void;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { merchant } = props;
  const funds = {
    Avg: t("catalog.fundType.Avg"),
    Broke: t("catalog.fundType.Broke"),
    Poor: t("catalog.fundType.Poor"),
    Rich: t("catalog.fundType.Rich"),
    RichQuickStart: t("catalog.fundType.RichQuickStart"),
    Unlimited: t("catalog.fundType.Unlimited"),
  };
  const types = {
    Armorer: t("catalog.craftsmanType.Armorer"),
    Crafter: t("catalog.craftsmanType.Crafter"),
    Enchanter: t("catalog.craftsmanType.Enchanter"),
    Smith: t("catalog.craftsmanType.Smith"),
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
    <div className="grid gap-2">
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
            </CollapsibleTrigger>
            <CollapsiblePanel className="grid gap-2 pt-1">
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
        <Collapsible>
          <CollapsibleTrigger className={CATALOG_ACTION}>{t("catalog.stock")}</CollapsibleTrigger>
          <CollapsiblePanel className="pt-1">
            {merchant.stock.length === 0 ? (
              <p>{t("catalog.empty")}</p>
            ) : (
              <MerchantStock merchant={merchant} strings={props.strings} />
            )}
          </CollapsiblePanel>
        </Collapsible>
      </div>
    </div>
  );
}

function MerchantStock(props: {
  readonly merchant: Merchant;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const result = useDataAtom(lootAtom);
  const loot = successOf(result);
  const { items, tables } = lootIndex(loot);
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
  const [contexts] = lineContexts(
    [{ section: t("catalog.stock"), ids: stock }],
    items,
    props.strings,
  );
  return (
    <ItemTipsProvider stock>
      <ul className="grid gap-1">
        {stock.map((item, index) => (
          <ItemLine
            key={item}
            id={item}
            item={items.get(item)}
            loot={loot}
            strings={props.strings}
            section={t("catalog.stock")}
            context={contexts?.[index]}
          />
        ))}
      </ul>
    </ItemTipsProvider>
  );
}
