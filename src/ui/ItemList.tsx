import {
  createTooltipController,
  Tooltip,
  TooltipContent,
  type TooltipController,
  TooltipTrigger,
} from "@ui-sdk/react/tooltip";
import { createContext, type ReactNode, use, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
  lootAtom,
  stringsAtom,
  successOf,
  useDataAtom,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { itemShard } from "../data/item-details.ts";
import { itemDetailsAtom } from "../data/item-details-data.ts";
import { plainGameText, textOf } from "../data/names.ts";
import type {
  ItemFacts,
  ItemIconFile,
  ItemId,
  ItemRef,
  LootFile,
  LootItem,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { CardFactList, cardFacts } from "../gwent/GwentCardView.tsx";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { HOVER_DELAY_MS } from "../map/selection.ts";
import { QuestLink } from "../quests/QuestLink.tsx";

export const QUALITY = new Map<number, string>([
  [1, "text-w3-quality-common"],
  [2, "text-w3-quality-master"],
  [3, "text-w3-quality-magic"],
  [4, "text-w3-quality-relic"],
  [5, "text-w3-quality-set"],
]);
const SUB = "text-w3-sub";
const HEADING = "font-medium text-w3-title";
const CARD_ITEM = "gwint";

// Icons are 64 px squares, or 64 × 128 for a sword; a list shows them in a 32 px box, the tooltip
// in a 64 px one, so the one file is sharp at both.
export function ItemIcon(props: {
  readonly icon: ItemIconFile | undefined;
  readonly large?: boolean;
}): ReactNode {
  const size = props.large === true ? "size-16" : "size-8";
  const pixels = props.large === true ? 64 : 32;
  if (props.icon === undefined) {
    return (
      <span aria-hidden="true" className={`${size} shrink-0 border border-w3-frame bg-w3-row`} />
    );
  }
  return (
    <img
      src={`${import.meta.env.BASE_URL}${props.icon}`}
      alt=""
      loading="lazy"
      decoding="async"
      width={pixels}
      height={pixels}
      className={`${size} shrink-0 object-contain`}
    />
  );
}

const itemName = (
  strings: StringsFile | undefined,
  id: StringId | undefined,
  fallback: string,
): string => plainGameText(textOf(strings, id) ?? fallback);

interface Tips {
  readonly controller: TooltipController<ItemId>;
  // Called by a line the pointer or focus reaches, before its tooltip opens.
  readonly mark: (line: HTMLElement) => void;
}

const ItemTips = createContext<Tips | undefined>(undefined);

// The tooltip's width, w-72, in rem.
const TIP_REM = 18;

// Beside the list when a side has room for the tooltip, else under or over the line, so it never
// covers the line on a narrow screen either.
const sideFor = (list: HTMLElement): "right" | "bottom" => {
  const room = TIP_REM * parseFloat(getComputedStyle(document.documentElement).fontSize);
  const { left, right } = list.getBoundingClientRect();
  return window.innerWidth - right >= room || left >= room ? "right" : "bottom";
};

// One tooltip for every item line inside: the lines are its triggers, each passing its item. Its
// anchor is the whole list's width at the line's height, so it never covers the line's count or quest.
export function ItemTipsProvider(props: { readonly children: ReactNode }): ReactNode {
  const [controller] = useState(() => createTooltipController<ItemId>());
  const list = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLElement | null>(null);
  const [side, setSide] = useState<"right" | "bottom">("right");
  const [anchor] = useState(() => ({
    getBoundingClientRect: (): DOMRect => {
      const outer = list.current?.getBoundingClientRect();
      const row = line.current?.getBoundingClientRect();
      if (outer === undefined || row === undefined) return row ?? outer ?? new DOMRect();
      return new DOMRect(outer.left, row.top, outer.width, row.height);
    },
  }));
  return (
    <ItemTips
      value={{
        controller,
        mark: (element) => {
          line.current = element;
          if (list.current !== null) setSide(sideFor(list.current));
        },
      }}
    >
      <div ref={list}>{props.children}</div>
      <Tooltip controller={controller} toggleable delay={HOVER_DELAY_MS}>
        <TooltipContent<ItemId>
          anchor={anchor}
          side={side}
          collisionPadding={8}
          // Opened without a line, as an agent's setOpen does, it has nothing to show. A diagram's
          // tooltip can be taller than the window: its inside scrolls once pinned by a click or tap,
          // so the frame, drawn on the outside, stays put.
          className={(state) =>
            state.payload === undefined
              ? "hidden"
              : "z-50 flex max-h-(--available-height) w-72 max-w-[calc(100vw-2rem)] flex-col w3-frame bg-w3-tooltip p-3 text-w3-body w3-type-counter"
          }
        >
          {(state) =>
            state.open && state.payload !== undefined ? (
              <div className="min-h-0 overflow-y-auto">
                <ItemTip id={state.payload} />
              </div>
            ) : null
          }
        </TooltipContent>
      </Tooltip>
    </ItemTips>
  );
}

// An item in a list: its icon and name, which open its tooltip, then what the list adds.
export function ItemLine(props: {
  readonly id: ItemId;
  readonly item: LootItem | undefined;
  readonly loot: LootFile | undefined;
  readonly strings: StringsFile | undefined;
  readonly section: string;
  readonly children?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  const tips = use(ItemTips);
  const { item, strings } = props;
  const name = itemName(strings, item?.nameStringId, props.id);
  const quest = item?.questId;
  const content = (
    <>
      <ItemIcon icon={item?.icon} />
      <span className={QUALITY.get(item?.quality ?? 1)}>{name}</span>
    </>
  );
  return (
    <li
      className="flex flex-wrap items-center gap-x-2 px-2 py-0.5 odd:bg-w3-row"
      onPointerEnter={(event) => tips?.mark(event.currentTarget)}
      onFocus={(event) => tips?.mark(event.currentTarget)}
    >
      {tips === undefined ? (
        <span className="flex items-center gap-2">{content}</span>
      ) : (
        <TooltipTrigger
          controller={tips.controller}
          payload={props.id}
          aria-label={t("catalog.itemIn", { name, section: props.section })}
          className="flex min-w-0 items-center gap-2 text-start hover:bg-w3-row-hover"
        >
          {content}
        </TooltipTrigger>
      )}
      {props.children}
      {quest === undefined ? null : (
        <QuestLink
          quest={quest}
          title={textOf(
            strings,
            props.loot?.quests?.find((each) => each.id === quest)?.titleStringId,
          )}
        />
      )}
    </li>
  );
}

// The game fills each `$S$` of a set bonus text with the next value (`GetLocStringByKeyExtWithParams`).
const withParams = (text: string, params: ReadonlyArray<string>): string => {
  let next = 0;
  return text.replaceAll("$S$", () => params[next++] ?? "");
};

function useStatText(): (stat: ItemFacts["stats"][number]) => string {
  const { t, i18n } = useTranslation();
  const number = (value: number) => formatNumber(value, i18n.language);
  const range = (min: number, max: number) =>
    min === max ? number(min) : t("catalog.range", { min: number(min), max: number(max) });
  return ({ min, max, percent }) =>
    percent === true
      ? t("catalog.statPercent", {
          number: range(Math.round(min * 100), Math.round(max * 100)),
        })
      : range(min, max);
}

function Facts(props: {
  readonly facts: ItemFacts;
  readonly loot: LootFile;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const statText = useStatText();
  const { facts, loot, strings } = props;
  const label = (id: StringId | undefined, fallback: string) =>
    plainGameText(textOf(strings, id) ?? fallback);
  const rows: ReadonlyArray<readonly [string, string]> = [
    ...facts.stats.map(
      (stat) => [label(stat.nameStringId, stat.attribute), statText(stat)] as const,
    ),
    ...(facts.level === undefined
      ? []
      : [
          [
            label(loot.labels?.requiredLevel, t("catalog.level")),
            formatNumber(facts.level, i18n.language),
          ] as const,
        ]),
    ...(facts.weight === undefined
      ? []
      : [
          [
            label(loot.labels?.weight, t("catalog.weight")),
            formatNumber(facts.weight, i18n.language),
          ] as const,
        ]),
    ...(facts.price === undefined
      ? []
      : [[t("catalog.price"), formatNumber(facts.price, i18n.language)] as const]),
  ];
  return (
    <>
      {rows.length === 0 ? null : (
        <dl className="grid grid-cols-[1fr_auto] gap-x-3">
          {rows.map(([name, value], index) => (
            <div key={`${name}/${index}`} className="contents">
              <dt className={SUB}>{name}</dt>
              <dd className="text-end tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
      )}
      {facts.descriptionStringId === undefined ? null : (
        <p>{label(facts.descriptionStringId, "")}</p>
      )}
      {facts.set === undefined ? null : (
        <div className="grid gap-1">
          <h5 className={HEADING}>{t("catalog.setBonuses")}</h5>
          {facts.set.lockedStringId === undefined ? null : (
            <p className={SUB}>{label(facts.set.lockedStringId, "")}</p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            {facts.set.bonuses.map((bonus) => (
              <div key={bonus.pieces} className="contents">
                <dt className={`${SUB} tabular-nums`}>
                  {t("catalog.setPieces", {
                    count: bonus.pieces,
                    number: formatNumber(bonus.pieces, i18n.language),
                  })}
                </dt>
                <dd>
                  {withParams(
                    label(bonus.textStringId, ""),
                    bonus.params.map((param) => formatNumber(param, i18n.language)),
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      )}
    </>
  );
}

function RefLine(props: {
  readonly item: ItemRef;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const { item, strings } = props;
  return (
    <li className="flex items-center gap-2">
      <ItemIcon icon={item.icon} />
      <span className={QUALITY.get(item.quality ?? 1)}>
        {itemName(strings, item.nameStringId, item.item)}
      </span>
      <span className={`${SUB} tabular-nums`}>
        {t("catalog.quantity", { number: formatNumber(item.quantity, i18n.language) })}
      </span>
    </li>
  );
}

function ItemTip(props: { readonly id: ItemId }): ReactNode {
  const { t } = useTranslation();
  const loot = successOf(useDataAtom(lootAtom));
  const strings = successOf(useDataAtom(stringsAtom(DEFAULT_LOCALE)));
  const item = loot?.items.find((each) => each.id === props.id);
  const shards = loot?.details ?? [];
  const path = shards.length === 0 ? undefined : shards[itemShard(props.id, shards.length)];
  const detailsResult = useOptionalDataAtom(
    path !== undefined && item?.category !== CARD_ITEM,
    itemDetailsAtom(path ?? ""),
  );
  if (loot === undefined) return <p role="status">{t("catalog.loading")}</p>;
  if (item?.category === CARD_ITEM) return <CardTip item={props.id} strings={strings} />;
  const detail = successOf(detailsResult)?.items.find((each) => each.id === props.id);
  const rarity = loot.labels?.rarity.find((each) => each.quality === item?.quality)?.nameStringId;
  return (
    <div className="grid gap-2">
      <div className="flex items-start gap-3">
        <ItemIcon icon={item?.icon} large />
        <div className="grid min-w-0">
          <span className={QUALITY.get(item?.quality ?? 1)}>
            {itemName(strings, item?.nameStringId, props.id)}
          </span>
          {detail?.typeStringId === undefined ? null : (
            <span className={SUB}>{plainGameText(textOf(strings, detail.typeStringId) ?? "")}</span>
          )}
          {rarity === undefined ? null : (
            <span className={SUB}>{plainGameText(textOf(strings, rarity) ?? "")}</span>
          )}
        </div>
      </div>
      {path !== undefined && detail === undefined && successOf(detailsResult) === undefined ? (
        <p role="status">{t("catalog.loading")}</p>
      ) : null}
      {detail === undefined ? null : <Facts facts={detail} loot={loot} strings={strings} />}
      {detail?.craft === undefined ? null : (
        <div className="grid gap-1 border-t border-w3-frame pt-2">
          <h5 className={HEADING}>{t("catalog.crafts")}</h5>
          <ul>
            <RefLine item={detail.craft.crafted} strings={strings} />
          </ul>
          {detail.craft.crafted.facts === undefined ? null : (
            <Facts facts={detail.craft.crafted.facts} loot={loot} strings={strings} />
          )}
          <h5 className={HEADING}>{t("catalog.ingredients")}</h5>
          <ul className="grid gap-1">
            {detail.craft.ingredients.map((ingredient) => (
              <RefLine key={ingredient.item} item={ingredient} strings={strings} />
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

// A Gwent card's item: the card's own picture and facts instead of an item's.
function CardTip(props: {
  readonly item: ItemId;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const gwent = successOf(useDataAtom(gwentAtom));
  const card = gwent?.cards.find((each) => each.item === props.item);
  if (gwent === undefined || card === undefined) return <p role="status">{t("catalog.loading")}</p>;
  const facts = cardFacts(card, gwent, props.strings, i18n.language);
  return (
    <div className="grid gap-2">
      <span className="text-w3-title">{facts.name}</span>
      {card.picture === undefined ? null : (
        <img
          src={`${import.meta.env.BASE_URL}${card.picture.large}`}
          alt=""
          decoding="async"
          width={152}
          height={220}
          className="h-55 w-38 object-contain"
        />
      )}
      <CardFactList facts={facts} gwent={gwent} strings={props.strings} />
      {facts.ability === undefined ? null : <p>{facts.ability}</p>}
      {facts.quote === undefined ? null : <p className={SUB}>{facts.quote}</p>}
    </div>
  );
}
