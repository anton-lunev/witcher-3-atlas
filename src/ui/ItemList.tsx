import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Info } from "lucide-react";
import {
  createContext,
  type ReactNode,
  use,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";
import { buttonVariants } from "../components/ui/button.tsx";
import { isSword, mainStat, shownMain, type StatRange, weaponHit } from "../data/gear.ts";
import type { GearRow } from "../items/gear-for-level.ts";
import { qualityName } from "../items/item-words.ts";
import { browseCategory } from "../items/browse.ts";
import { categoryName } from "../items/category-name.ts";
import {
  activeLocaleAtom,
  isSettledFailure,
  lootAtom,
  searchAtom,
  stringsAtom,
  successOf,
  useDataAtom,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import {
  comparisonStats,
  detailPath,
  equippedAtom,
  inOrderOf,
  type Worn,
} from "../items/equipped-gear.ts";
import { StatDifference } from "../items/StatDifference.tsx";
import { AutoLevelCard, AutoLevelMark, MARKED_NAME } from "../items/AutoLevelMark.tsx";
import { shownStat } from "../data/item-details.ts";
import { itemDetailsAtom } from "../data/item-details-data.ts";
import { itemName, namedItemText, plainGameText, textOf } from "../data/names.ts";
import type {
  ItemFacts,
  ItemIconFile,
  ItemId,
  ItemRef,
  ItemStat,
  LootFile,
  LootItem,
  SearchItem,
  StringId,
  StringsFile,
} from "../data/schema.ts";
import { GwentCardTip } from "../gwent/GwentCardView.tsx";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { OpenItem } from "../items/open-item.ts";
import { RowPlace } from "../items/selected-row.ts";
import { findSources } from "../items/sources.ts";
import { QuestLink } from "../quests/QuestLink.tsx";
import { type AbilityTable, copyLevel } from "../saves/equipped-stats.ts";
import { useOwnedLine } from "../saves/use-owned.ts";
import { DETAIL_LINK, LINK_TARGET, SECTION_HEADING, SUB_TEXT } from "./classes.ts";
import { QUALITY } from "./item-quality.ts";
import { listLine, listRow } from "./ListRow.tsx";

// 1 px on top centres a line's text on its 32 px icon by the caps, as in every row (docs/ui.md §6.8).
export const LINE_TEXT = "pt-px";
export { QUALITY };
export const OWNED_MARK = "text-w3-quest";
export const ITEM_LINK =
  "text-start underline decoration-w3-sub underline-offset-2 hover:text-w3-bright";
const CARD_ITEM = "gwint";
const ITEM_ROW = listRow({ kind: "item" });
const BROWSE_ROW = listRow({ kind: "browse", band: "none", trailing: "action" });
const ITEM_LINE = listLine({ kind: "item" });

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

// What an item line and its popover read of an item: a loot item or an item catalogue entry.
export type TipItem = Pick<
  LootItem,
  "nameStringId" | "kindStringId" | "category" | "quality" | "icon" | "questId" | "scales"
> & {
  // An item the catalogue names brings its quest's title, which the loot file may not list.
  readonly questTitleStringId?: StringId | undefined;
};

// Items the loot file may lack, from the item catalogue, with the strings that name them.
export interface TipCatalog {
  readonly items: ReadonlyMap<ItemId, TipItem>;
  readonly strings: StringsFile | undefined;
}

interface Tips {
  readonly list: { readonly current: HTMLElement | null };
  // In a merchant's stock an item takes the player's level (docs/data-sources.md, Item tooltip).
  readonly stock: boolean;
  readonly linkNames: boolean;
  readonly catalog: TipCatalog | undefined;
  // False in the save's own inventory, where every line is the save's.
  readonly owned: boolean;
}

const ItemTips = createContext<Tips | undefined>(undefined);

// Minimum card width in rem, plus the gap and viewport margin (docs/ui.md §12).
const TIP_REM = 18;
const TIP_EDGE_PX = 12;
const SCROLL_BOX = "[data-item-details]";
// A box that scrolls ends in `pb-0.5`: the last line's box is 1 px taller than the line (docs/ui.md §12).
const SCROLL_CARD = "min-h-0 overflow-y-auto overscroll-contain pb-0.5 w3-scroll";

// The card the list stands in; a list outside a card is its own frame.
const frameOf = (list: HTMLElement | null): HTMLElement | null =>
  list?.closest<HTMLElement>("[data-item-frame]") ?? list;

// Left of the card, else right of it, else under or over the line, so it never covers the line on
// a narrow screen either.
function placementFor(list: HTMLElement | null, paired: boolean) {
  const frame = frameOf(list);
  if (!frame) return { side: "left", wide: false } as const;
  const { left, right } = frame.getBoundingClientRect();
  const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const space = window.innerWidth - right;
  const room = TIP_REM * rem + TIP_EDGE_PX;
  const pair = (2 * TIP_REM + 0.5) * rem + TIP_EDGE_PX;
  if (paired && (left >= pair || space >= pair))
    return { side: left >= pair ? "left" : "right", wide: true } as const;
  return { side: left >= room ? "left" : space >= room ? "right" : "bottom", wide: false } as const;
}

// The item lines inside open popovers anchored to the card's width at the line's height, so a
// popover never covers its line.
export function ItemTipsProvider(props: {
  readonly children: ReactNode;
  readonly stock?: boolean;
  readonly linkNames?: boolean;
  readonly catalog?: TipCatalog | undefined;
  readonly owned?: boolean;
}): ReactNode {
  const list = useRef<HTMLDivElement>(null);
  return (
    <ItemTips
      value={{
        list,
        stock: props.stock === true,
        linkNames: props.linkNames === true,
        catalog: props.catalog,
        owned: props.owned !== false,
      }}
    >
      <div ref={list}>{props.children}</div>
    </ItemTips>
  );
}

// UI SDK coordinates hover between triggers, but list previews start on a separate selection button.
let preview: ((open: false) => void) | undefined;

function between(row: DOMRect, card: DOMRect, x: number, y: number) {
  return (
    (y >= row.top &&
      y <= row.bottom &&
      ((x >= row.right && x <= card.left) || (x >= card.right && x <= row.left))) ||
    (x >= row.left &&
      x <= row.right &&
      ((y >= row.bottom && y <= card.top) || (y >= card.bottom && y <= row.top)))
  );
}

export function MissingItem(props: { readonly clear: () => void }): ReactNode {
  const { clear } = props;
  useEffect(() => clear(), [clear]);
  return null;
}

export function ItemPopover(props: {
  readonly label: string;
  readonly name: string;
  readonly nameStringId: StringId | undefined;
  readonly tips?: Tips;
  readonly children?: ReactNode;
  readonly tip: ReactNode;
  readonly describedBy?: string | undefined;
  readonly comparison?: ReactNode;
  readonly selection?: {
    readonly label: string;
    readonly current: boolean;
    readonly description: string | undefined;
    readonly dim?: boolean;
    readonly choose: () => void;
  };
  // A row of the caller's own in place of the selection button, such as a checklist row's label;
  // it previews on hover and keyboard focus the same way.
  readonly row?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  const openItem = use(OpenItem);
  const { nameStringId, selection, comparison } = props;
  const listed = selection !== undefined || props.row !== undefined;
  const rowButton = useRef<HTMLButtonElement>(null);
  const arrival = selection?.current ? use(RowPlace) : undefined;
  useEffect(() => {
    if (rowButton.current) arrival?.onArrival(rowButton.current);
  }, [arrival]);
  const rowBox = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const crossing = useRef<AbortController | undefined>(undefined);
  const [{ side, wide }, setPlacement] = useState(() => placementFor(null, false));
  const scroll = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<false | "hover" | "press">(false);
  const [anchor] = useState(() => ({
    getBoundingClientRect: (): DOMRect => {
      const line = trigger.current?.closest("li") ?? null;
      const outer = frameOf(props.tips?.list.current ?? line)?.getBoundingClientRect();
      const row = line?.getBoundingClientRect();
      if (outer === undefined || row === undefined) return row ?? outer ?? new DOMRect();
      return new DOMRect(outer.left, row.top, outer.width, row.height);
    },
  }));
  useEffect(() => {
    if (open !== "hover") return;
    preview = setOpen;
    return () => {
      crossing.current?.abort();
      if (preview === setOpen) preview = undefined;
    };
  }, [open]);
  const paired = !!comparison;
  useEffect(() => {
    if (!open || !paired) return;
    const reposition = () =>
      setPlacement(placementFor(trigger.current?.closest("li") ?? null, true));
    window.addEventListener("resize", reposition);
    return () => window.removeEventListener("resize", reposition);
  }, [open, paired]);
  // Stacking the cards replaces the focused scroll box, leaving focus on the document.
  useLayoutEffect(() => {
    if (open === "press" && document.activeElement === document.body) scroll.current?.focus();
  }, [open, wide]);
  const show = (mode: "hover" | "press") => {
    if (preview !== setOpen) preview?.(false);
    const frame = props.tips?.list.current ?? trigger.current?.closest("li") ?? null;
    setPlacement(placementFor(frame, paired));
    setOpen(mode);
  };
  const visit =
    openItem &&
    ((name: StringId) => {
      setOpen(false);
      openItem(name);
    });
  const action =
    !visit || nameStringId === undefined ? null : (
      <WhereToGet
        name={props.name}
        nameStringId={nameStringId}
        onOpen={() => visit(nameStringId)}
        listed={!!selection}
      />
    );
  const besides = wide && paired;
  const layout = besides
    ? "w-[48.5rem] ltr:data-[side=left]:[&>div]:flex-row-reverse rtl:data-[side=right]:[&>div]:flex-row-reverse"
    : "w-72 has-[[data-comparison]]:w-120";
  // Side by side, each card scrolls on its own, so the candidate stays in view (docs/ui.md 6.25.1).
  const card = `${SCROLL_CARD} relative min-w-0 flex-1 basis-0 w3-frame w3-glass p-3`;
  // A catalogue page has 100 triggers. Mount only the hovered or pressed card’s content.
  const content = (!listed || open) && (
    <PopoverContent
      ref={popup}
      {...(props.tips || !open ? {} : { container: document.body })}
      anchor={anchor}
      side={side}
      sideOffset={4}
      align="start"
      collisionPadding={8}
      {...(listed && open === "hover"
        ? { initialFocus: "none", finalFocus: "none" }
        : // A press after the hover preview leaves the open card's return target where focus
          // was when the preview opened; the press belongs to the trigger.
          { initialFocus: SCROLL_BOX, finalFocus: () => trigger.current })}
      className={`z-50 flex max-h-[calc(100dvh-1rem)] max-w-[min(var(--available-width),calc(100vw-2rem))] flex-col text-w3-body w3-type-counter ${layout} ${paired ? "" : "w3-frame w3-glass p-3"} ${props.tips ? "" : "data-[side=top]:max-h-(--available-height) data-[side=bottom]:max-h-(--available-height)"}`}
    >
      {besides ? (
        <div data-item-pair="" className="flex min-h-0 gap-2">
          <OpenItem value={visit}>
            <div
              ref={scroll}
              data-item-details=""
              role="region"
              aria-label={t("catalog.itemDetails")}
              tabIndex={0}
              className={`grid content-start gap-2 ${card}`}
            >
              {props.tip}
              {action}
            </div>
            <div
              role="region"
              aria-label={t("items.equipped")}
              tabIndex={0}
              className={`grid content-start gap-2 ${card}`}
            >
              {comparison}
            </div>
          </OpenItem>
        </div>
      ) : (
        <div
          ref={scroll}
          data-item-details=""
          role="region"
          aria-label={t("catalog.itemDetails")}
          tabIndex={0}
          className={`${SCROLL_CARD} ${paired ? "flex flex-col items-start gap-2" : ""}`}
        >
          <OpenItem value={visit}>
            {paired ? (
              <>
                <div className="relative flex w-full min-w-0 flex-col w3-frame w3-glass p-3">
                  {props.tip}
                  {action}
                </div>
                <div className="relative grid w-full min-w-0 gap-2 w3-frame w3-glass p-3">
                  {comparison}
                </div>
              </>
            ) : (
              props.tip
            )}
          </OpenItem>
        </div>
      )}
      {paired ? null : action}
    </PopoverContent>
  );
  return (
    <Popover
      open={!!open}
      openOnHover={!listed}
      delay={0}
      closeDelay={0}
      onOpenChange={(next, details) => {
        if (
          listed &&
          open === "hover" &&
          details.reason === "focus-out" &&
          (rowButton.current ?? rowBox.current)?.contains(document.activeElement)
        ) {
          details.cancel();
          return;
        }
        if (listed && open === "hover" && details.reason === "trigger-press") {
          details.cancel();
          setOpen("press");
          scroll.current?.focus();
          return;
        }
        if (next) show(details.reason === "trigger-hover" ? "hover" : "press");
        else setOpen(false);
      }}
    >
      {listed ? (
        <div
          className={selection ? "relative min-w-0" : "relative flex min-w-0 flex-1 items-stretch"}
          onPointerEnter={() => crossing.current?.abort()}
          onPointerMove={(event) => {
            // Filtering can move a row under a stationary pointer and cover the filters.
            if (event.pointerType === "mouse" && !open) show("hover");
          }}
          onPointerLeave={(event) => {
            if (open !== "hover") return;
            // The selection button is outside UI SDK's hover trigger. Keep its preview over the
            // gap without putting an invisible hit target over the panel's scrollbar.
            const row = event.currentTarget.getBoundingClientRect();
            const card = popup.current?.getBoundingClientRect();
            if (!card || !between(row, card, event.clientX, event.clientY)) {
              setOpen(false);
              return;
            }
            const controller = new AbortController();
            crossing.current = controller;
            document.addEventListener(
              "pointermove",
              ({ clientX, clientY }) => {
                if (!between(row, card, clientX, clientY)) setOpen(false);
              },
              { signal: controller.signal },
            );
          }}
        >
          {selection ? (
            <Button
              ref={rowButton}
              onFocus={(event) => {
                if (!open && event.currentTarget.matches(":focus-visible")) show("hover");
              }}
              aria-label={selection.label}
              aria-current={selection.current ? "true" : undefined}
              aria-describedby={selection.description}
              className={`${BROWSE_ROW} ${selection.dim ? "opacity-80 hover:opacity-100 focus-visible:opacity-100" : ""}`}
              onClick={() => {
                setOpen(false);
                selection.choose();
              }}
            >
              {props.children}
            </Button>
          ) : (
            <div
              ref={rowBox}
              className="flex min-w-0 flex-1"
              onFocus={(event) => {
                if (!open && event.target.matches(":focus-visible")) show("hover");
              }}
            >
              {props.row}
            </div>
          )}
          <div
            className={
              selection
                ? "absolute inset-y-0 end-0 flex items-center"
                : "flex shrink-0 items-center"
            }
          >
            <PopoverTrigger
              ref={trigger}
              aria-label={props.label}
              className={buttonVariants({ variant: "header" })}
            >
              <Info aria-hidden="true" className="size-5" />
            </PopoverTrigger>
          </div>
          {content}
        </div>
      ) : (
        <>
          <PopoverTrigger
            ref={trigger}
            aria-label={props.label}
            aria-describedby={props.describedBy}
            className={ITEM_ROW}
          >
            {props.children}
          </PopoverTrigger>
          {content}
        </>
      )}
    </Popover>
  );
}

// False only when the search file is already loaded and holds no row of the item; the check never
// fetches the file, which the item view loads when opened (docs/ui.md 6.22).
function useKnownToSearch(name: StringId | undefined): boolean {
  const registry = use(RegistryContext);
  const [loaded] = useState(() => registry.has(searchAtom));
  const file = successOf(useOptionalDataAtom(loaded && name !== undefined, searchAtom));
  return name !== undefined && (file === undefined || findSources(file, name) !== undefined);
}

function WhereToGet(props: {
  readonly name: string;
  readonly nameStringId: StringId;
  readonly onOpen: () => void;
  readonly listed: boolean;
}): ReactNode {
  const { t } = useTranslation();
  if (!useKnownToSearch(props.nameStringId) && !props.listed) return null;
  return (
    <Button
      onClick={props.onOpen}
      aria-label={t("items.openLabel", { name: props.name })}
      className={`${DETAIL_LINK} mt-2 self-start transition-colors ease-out`}
    >
      {t("items.open")}
    </Button>
  );
}

// A nameless item has no item view, as it has no search row: a view titled by its kind word would
// stand for every nameless item of that kind (docs/ui.md 6.22).
const viewable = (strings: StringsFile | undefined, id: StringId | undefined) =>
  namedItemText(strings, id) === undefined ? undefined : id;

// What sets lines apart whose names would read the same: their place among the lines of their name
// in their section, and whether their name is shared anywhere in the card.
export interface LineContext {
  readonly ordinal: readonly [number, number] | undefined;
  readonly nameShared: boolean;
}

export function lineContexts(
  groups: ReadonlyArray<{ readonly section: string; readonly ids: ReadonlyArray<ItemId> }>,
  items: ReadonlyMap<ItemId, TipItem>,
  strings: StringsFile | undefined,
): ReadonlyArray<ReadonlyArray<LineContext>> {
  const nameOf = (id: ItemId) => itemName(strings, items.get(id));
  const keyOf = (id: ItemId, section: string) => `${nameOf(id)}\u0000${section}`;
  const totals = new Map<string, number>();
  const names = new Map<string, number>();
  for (const { section, ids } of groups) {
    for (const id of ids) {
      totals.set(keyOf(id, section), (totals.get(keyOf(id, section)) ?? 0) + 1);
      names.set(nameOf(id), (names.get(nameOf(id)) ?? 0) + 1);
    }
  }
  const seen = new Map<string, number>();
  return groups.map(({ section, ids }) =>
    ids.map((id) => {
      const key = keyOf(id, section);
      const total = totals.get(key) ?? 1;
      const number = (seen.get(key) ?? 0) + 1;
      seen.set(key, number);
      return {
        ordinal: total > 1 ? ([number, total] as const) : undefined,
        nameShared: (names.get(nameOf(id)) ?? 0) > 1,
      };
    }),
  );
}

// An item in a list: its icon and name, which open its popover, then what the list adds.
export function ItemLine(props: {
  readonly id: ItemId;
  readonly item: TipItem | undefined;
  // Only its quests' titles are read; the item catalogue lists the same.
  readonly loot: Pick<LootFile, "quests"> | undefined;
  readonly strings: StringsFile | undefined;
  readonly section: string;
  readonly context?: LineContext | undefined;
  readonly children?: ReactNode;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const tips = use(ItemTips);
  const { item, strings } = props;
  const name = itemName(strings, item);
  const quest = item?.questId;
  const ordinal = props.context?.ordinal;
  const owned = useOwnedLine(tips?.owned === false ? undefined : props.id, item?.category);
  // A line of the save's own inventory is a copy whose level was set when it spawned.
  const scale = tips?.owned !== false && item?.scales !== undefined;
  const markId = useId();
  const place =
    ordinal === undefined
      ? t("catalog.itemIn", { name, section: props.section })
      : t("catalog.itemInNumbered", {
          name,
          section: props.section,
          number: formatNumber(ordinal[0], i18n.language),
          total: formatNumber(ordinal[1], i18n.language),
        });
  const label = owned === undefined ? place : t("items.withOwned", { label: place, owned });
  // The button spans the row up to the quest link, so its hover, focus and click cover the count
  // and the empty space too.
  const content = (
    <>
      <span className="flex min-w-0 items-center gap-2">
        <ItemIcon icon={item?.icon} />
        <span className="flex min-w-0 items-center">
          <span
            className={`${LINE_TEXT} ${tips?.linkNames ? ITEM_LINK : ""} ${QUALITY.get(item?.quality ?? 1) ?? ""} ${scale ? MARKED_NAME : ""}`}
          >
            {name}
          </span>
          {scale ? <AutoLevelMark id={markId} squeeze /> : null}
        </span>
      </span>
      {props.children}
      {owned === undefined ? null : <span className={`${LINE_TEXT} ${OWNED_MARK}`}>{owned}</span>}
    </>
  );
  return (
    <li className="flex flex-wrap items-center odd:bg-w3-list-band">
      {tips === undefined ? (
        <span className={ITEM_LINE}>{content}</span>
      ) : (
        <ItemPopover
          tip={<ItemTip id={props.id} />}
          tips={tips}
          label={label}
          describedBy={scale ? markId : undefined}
          name={name}
          nameStringId={viewable(strings, item?.nameStringId)}
        >
          {content}
        </ItemPopover>
      )}
      {quest === undefined ? null : (
        <span className="px-2 pb-1">
          <QuestLink
            quest={quest}
            // Named after its item, so two items of one quest in a card each keep a link of their own.
            owner={props.context?.nameShared === true ? place : name}
            title={textOf(
              strings,
              item?.questTitleStringId ??
                props.loot?.quests?.find((each) => each.id === quest)?.titleStringId,
            )}
          />
        </span>
      )}
    </li>
  );
}

// The game fills each `$S$` of a set bonus text with the next value (`GetLocStringByKeyExtWithParams`).
const withParams = (text: string, params: ReadonlyArray<string>): string => {
  let next = 0;
  return text.replaceAll("$S$", () => params[next++] ?? "");
};

function useStatText(): (stat: ItemFacts["stats"][number], sword?: boolean) => string {
  const { t, i18n } = useTranslation();
  const number = (value: number) => formatNumber(value, i18n.language);
  const range = (min: number, max: number) =>
    min === max ? number(min) : t("catalog.range", { min: number(min), max: number(max) });
  return ({ min, max, percent }, sword) => {
    if (sword && min !== max) return t("catalog.valueSpan", { min: number(min), max: number(max) });
    if (sword) {
      const hit = weaponHit(min);
      return range(hit.min, hit.max);
    }
    return percent === true
      ? t("catalog.statPercent", {
          number: range(Math.round(min * 100), Math.round(max * 100)),
        })
      : range(min, max);
  };
}

export interface SavedCopy {
  readonly stats: ReadonlyArray<ItemStat> | undefined;
  readonly main: ItemStat | undefined;
  readonly table?: AbilityTable;
  readonly copy?: {
    readonly abilities: ReadonlyMap<string, number>;
    readonly roll: number | undefined;
    // The copy's own quality where its definition rolls one.
    readonly quality: number | undefined;
  };
}

interface Lines {
  readonly gear?: GearRow | undefined;
  readonly saved?: SavedCopy | undefined;
  readonly listing?: SearchItem | undefined;
  readonly stock?: boolean | undefined;
  readonly facts: ItemFacts;
  readonly loot: LootFile;
}

function statLines(props: Lines, worn: Worn) {
  const { gear, saved, facts } = props;
  const listing = gear?.item ?? props.listing;
  const stock = props.stock === true || !!listing?.sold.length;
  const compared =
    !saved && (worn?.stats || gear)
      ? comparisonStats(
          facts,
          worn?.table ?? new Map(props.loot.abilities),
          gear?.level ?? worn?.level ?? null,
          stock,
          listing,
        )
      : undefined;
  const lines = saved ? (saved.stats ?? []) : (compared ?? facts.stats);
  const main = saved?.main?.attribute ?? gear?.item.gear?.stat;
  const stats = main
    ? lines.toSorted((a, b) => Number(b.attribute === main) - Number(a.attribute === main))
    : lines;
  const scaling =
    !saved &&
    !gear &&
    facts.scaling !== undefined &&
    (facts.scaling.where === "everywhere" || stock)
      ? facts.scaling
      : undefined;
  return { compared, stats, main, scaling, unknown: compared ? undefined : scaling?.attribute };
}

// The candidate's stat rows in its card's order, which the equipped card follows.
function rowOrder(props: Lines, worn: Worn) {
  const { stats, unknown } = statLines(props, worn);
  return [...(unknown ? [unknown] : []), ...stats.map((stat) => stat.attribute)];
}

export function Facts(
  props: Lines & {
    readonly span?: ItemLevels | undefined;
    readonly comparisonOnly?: boolean;
    readonly order?: ReadonlyArray<string> | undefined;
    readonly strings: StringsFile | undefined;
    readonly quality?: number | undefined;
  },
): ReactNode {
  const { t, i18n } = useTranslation();
  const statText = useStatText();
  const { gear, saved, facts, loot, strings } = props;
  const worn = useAtomValue(equippedAtom(facts.category ?? ""));
  const { compared, main, scaling, unknown, ...lines } = statLines(props, worn);
  const stats = props.order ? inOrderOf(lines.stats, props.order) : lines.stats;
  const equipped = compared ? worn?.stats : undefined;
  const label = (id: StringId | undefined, fallback: string) =>
    plainGameText(textOf(strings, id) ?? fallback);
  const number = (value: number) => formatNumber(value, i18n.language);
  const scales = t("catalog.scalesWithLevel");
  const span =
    facts.level !== undefined && props.span?.level !== undefined ? props.span : undefined;
  const low = gear?.required.min ?? span?.level ?? facts.level;
  const high = gear?.required.max ?? (span ? span.levelMax : facts.levelMax);
  const roll = saved?.copy?.roll;
  const savedLevel =
    saved?.stats && saved.copy && saved.table && roll !== undefined
      ? copyLevel(facts, saved.copy.abilities, saved.table, roll, props.quality ?? 1)
      : undefined;
  const level = scaling
    ? scales
    : savedLevel !== undefined
      ? number(savedLevel)
      : low === undefined || (saved && facts.scaling)
        ? undefined
        : high === undefined || high === low
          ? number(low)
          : t("catalog.range", { min: number(low), max: number(high) });
  const rows: Array<readonly [string, string, ReactNode?]> = [];
  const previous = new Map(equipped?.map((stat) => [stat.attribute, stat]));
  if (unknown) {
    rows.push([label(scaling?.nameStringId, unknown), scales]);
    previous.delete(unknown);
  }
  const primary = mainStat(facts.category);
  const shown = (stat: ItemStat) => {
    if (stat.attribute === primary) return { ...stat, ...shownMain(facts.category, stat) };
    if (stat.percent)
      return { ...stat, min: shownStat(stat.min, true), max: shownStat(stat.max, true) };
    return stat;
  };
  let damageSpan: StatRange | undefined;
  for (const line of stats) {
    const given = gear?.stat && line.attribute === main ? { ...line, ...gear.stat } : line;
    if (given.attribute === unknown) continue;
    const stat = shown(given);
    const sword = stat.attribute === primary && isSword(facts.category);
    if (sword && stat.min !== stat.max) damageSpan = stat;
    const worn = previous.get(stat.attribute);
    const current = worn && shown(worn);
    previous.delete(stat.attribute);
    const difference = current
      ? { min: stat.min - current.max, max: stat.max - current.min }
      : equipped
        ? stat
        : undefined;
    rows.push([
      label(stat.nameStringId, stat.attribute),
      statText(stat, sword),
      difference && (
        <StatDifference key={stat.attribute} value={difference} percent={stat.percent} />
      ),
    ]);
  }
  for (const stat of previous.values()) {
    const value = shown(stat);
    const loss = { min: -value.max, max: -value.min };
    rows.push([
      label(stat.nameStringId, stat.attribute),
      "—",
      <StatDifference key={stat.attribute} value={loss} percent={stat.percent} />,
    ]);
  }
  if (!props.comparisonOnly) {
    if (level !== undefined)
      rows.push([label(loot.labels?.requiredLevel, t("catalog.level")), level]);
    if (facts.weight !== undefined)
      rows.push([label(loot.labels?.weight, t("catalog.weight")), number(facts.weight)]);
    // The game prices a copy natively and the atlas cannot reproduce it, so a saved copy shows none.
    if (facts.price !== undefined && !saved) rows.push([t("catalog.price"), number(facts.price)]);
  }
  const differences = rows.some(([, , difference]) => !!difference);
  return (
    <>
      {saved && !saved.stats ? <p>{t("items.gear.unknownStats")}</p> : null}
      {rows.length === 0 ? null : (
        <dl
          data-comparison={differences || undefined}
          className={`grid gap-x-2 wrap-anywhere tabular-nums ${differences ? "grid-cols-[minmax(0,1fr)_auto_auto]" : "grid-cols-[minmax(0,1fr)_auto]"}`}
        >
          {rows.map(([name, value, difference], index) => (
            <div
              key={`${name}/${index}`}
              className="col-span-full grid grid-cols-subgrid py-0.5 odd:bg-w3-list-band"
            >
              <dt className={SUB_TEXT}>{name}</dt>
              <dd className="text-end">
                <bdi dir="ltr">{value}</bdi>
              </dd>
              {difference ? <dd className="text-end">{difference}</dd> : null}
            </div>
          ))}
        </dl>
      )}
      {damageSpan ? (
        <p className={SUB_TEXT}>
          {t("catalog.damageSpan", {
            min: number(damageSpan.min),
            max: number(damageSpan.max),
          })}
        </p>
      ) : null}
      {props.comparisonOnly || facts.descriptionStringId === undefined ? null : (
        <p>{label(facts.descriptionStringId, "")}</p>
      )}
      {props.comparisonOnly || facts.set === undefined ? null : (
        <div className="grid gap-1">
          <h5 className={SECTION_HEADING}>{t("catalog.setBonuses")}</h5>
          {facts.set.lockedStringId === undefined ? null : (
            <p className={SUB_TEXT}>{label(facts.set.lockedStringId, "")}</p>
          )}
          <dl className="grid grid-cols-[auto_1fr] gap-x-3">
            {facts.set.bonuses.map((bonus) => (
              <div key={bonus.pieces} className="contents">
                <dt className={`${SUB_TEXT} tabular-nums`}>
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
  const openItem = use(OpenItem);
  const { item, strings } = props;
  const name = itemName(strings, item);
  const viewableName = viewable(strings, item.nameStringId);
  const nameStringId = useKnownToSearch(viewableName) ? viewableName : undefined;
  const tips = use(ItemTips);
  const owned = useOwnedLine(tips?.owned === false ? undefined : item.item);
  const linked = openItem !== undefined && nameStringId !== undefined;
  return (
    <li className="flex flex-wrap items-center gap-x-2">
      <ItemIcon icon={item.icon} />
      {!linked ? (
        <span className={QUALITY.get(item.quality ?? 1)}>{name}</span>
      ) : (
        <Button
          onClick={() => openItem(nameStringId)}
          aria-label={t("items.openLabel", { name })}
          aria-description={owned}
          className={`${LINK_TARGET} ${ITEM_LINK} ${QUALITY.get(item.quality ?? 1) ?? ""}`}
        >
          {name}
        </Button>
      )}
      <span className={`${SUB_TEXT} tabular-nums`}>
        {t("catalog.quantity", { number: formatNumber(item.quantity, i18n.language) })}
      </span>
      {owned === undefined ? null : (
        <span aria-hidden={linked || undefined} className={OWNED_MARK}>
          {owned}
        </span>
      )}
    </li>
  );
}

export interface ItemLevels {
  readonly level?: number | undefined;
  readonly levelMax?: number | undefined;
}

export interface ItemLook {
  readonly icon?: ItemIconFile | undefined;
  readonly quality?: number | undefined;
  readonly nameStringId?: StringId | undefined;
  readonly category?: string | undefined;
}

// Independent scroll boxes can't share a grid track. Match their headers as tooltip data arrives.
function alignHeaders(header: HTMLDivElement | null) {
  if (!header) return;
  const pair = header.closest<HTMLElement>("[data-item-pair]");
  if (!pair) return;
  const key = header.closest(SCROLL_BOX) ? "--candidate-height" : "--equipped-height";
  const measure = () => pair.style.setProperty(key, `${header.getBoundingClientRect().height}px`);
  const observer = new ResizeObserver(measure);
  observer.observe(header);
  measure();
  return () => {
    observer.disconnect();
    pair.style.removeProperty(key);
  };
}

export function ItemTip(props: {
  readonly id: ItemId | undefined;
  readonly item?: ItemLook | undefined;
  readonly strings?: StringsFile | undefined;
  readonly gear?: GearRow | undefined;
  readonly span?: ItemLevels | undefined;
  readonly saved?: SavedCopy;
  readonly against?: { readonly id: ItemId | undefined; readonly gear: GearRow | undefined };
  readonly secondary?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  const loot = successOf(useDataAtom(lootAtom));
  const tips = use(ItemTips);
  const catalog = tips?.catalog;
  const mainStrings = successOf(useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom))));
  const strings = props.strings ?? catalog?.strings ?? mainStrings;
  const item =
    props.item ??
    (props.id === undefined ? undefined : catalog?.items.get(props.id)) ??
    loot?.items.find((each) => each.id === props.id);
  const owned = useOwnedLine(
    tips?.owned === false || props.saved ? undefined : props.id,
    item?.category,
  );
  const path = props.id === undefined ? undefined : detailPath(loot, props.id);
  const detailsResult = useOptionalDataAtom(
    path !== undefined && item?.category !== CARD_ITEM,
    itemDetailsAtom(path ?? ""),
  );
  const rival = props.against?.id;
  const rivalPath = rival === undefined ? undefined : detailPath(loot, rival);
  const rivalResult = useOptionalDataAtom(
    rivalPath !== undefined,
    itemDetailsAtom(rivalPath ?? ""),
  );
  const rivalDetail = successOf(rivalResult)?.items.find((each) => each.id === rival);
  // A diagram compares through the item it crafts (its card's second Facts).
  const crafted = rivalDetail?.craft?.crafted.facts;
  const rivalFacts = crafted ?? rivalDetail;
  const rivalWorn = useAtomValue(equippedAtom(rivalFacts?.category ?? ""));
  if (loot === undefined) return <p role="status">{t("catalog.loading")}</p>;
  const order =
    rivalFacts &&
    rowOrder(
      crafted
        ? { facts: crafted, loot }
        : { facts: rivalFacts, loot, gear: props.against?.gear, stock: tips?.stock },
      rivalWorn,
    );
  if (props.id !== undefined && item?.category === CARD_ITEM)
    return <CardTip item={props.id} strings={strings} />;
  const details = successOf(detailsResult);
  const detail = details?.items.find((each) => each.id === props.id);
  const quality =
    props.saved?.copy?.quality ??
    props.gear?.item.quality ??
    item?.quality ??
    (props.saved && item ? 1 : undefined);
  const title = <span className={QUALITY.get(quality ?? 1)}>{itemName(strings, item)}</span>;
  const rarity = loot.labels?.rarity.find((each) => each.quality === quality)?.nameStringId;
  const kind =
    textOf(strings, detail?.typeStringId) ??
    (props.item?.category && categoryName(browseCategory(props.item.category), t));
  const grade =
    textOf(strings, rarity) ?? (props.item && quality ? qualityName(quality, t) : undefined);
  const autoLevelHere = !props.saved && tips?.owned !== false && detail?.scaling;
  return (
    <div className="grid min-w-0 gap-2 wrap-anywhere">
      <div className="min-h-[max(var(--candidate-height,0rem),var(--equipped-height,0rem))]">
        <div ref={alignHeaders} className="grid gap-2">
          <div className="flex items-start gap-3">
            <ItemIcon icon={item?.icon} large />
            <div className="grid min-w-0">
              {props.secondary ? title : <PopoverTitle render={title} />}
              {kind && <span className={SUB_TEXT}>{plainGameText(kind)}</span>}
              {grade && <span className={SUB_TEXT}>{plainGameText(grade)}</span>}
              {autoLevelHere ? (
                <span className="pt-1">
                  <AutoLevelMark />
                </span>
              ) : null}
              {owned && <span className={OWNED_MARK}>{t("items.inYourSave", { owned })}</span>}
            </div>
            {props.saved ? (
              <h4 className={`ms-auto shrink-0 ${SECTION_HEADING}`}>{t("items.equipped")}</h4>
            ) : null}
          </div>
          {autoLevelHere ? <AutoLevelCard detail={detail} stock={tips?.stock === true} /> : null}
        </div>
      </div>
      {path !== undefined && details === undefined ? (
        <p role="status">
          {isSettledFailure(detailsResult) ? t("catalog.detailsUnavailable") : t("catalog.loading")}
        </p>
      ) : null}
      {detail === undefined ? (
        props.saved && (!path || details || isSettledFailure(detailsResult)) ? (
          <p>{t("items.gear.unknownStats")}</p>
        ) : null
      ) : rivalResult.waiting && (props.saved?.stats?.length ?? 0) > 1 ? (
        <p role="status">{t("catalog.loading")}</p>
      ) : (
        <Facts
          gear={props.gear}
          span={detail.craft?.crafted.facts ? undefined : props.span}
          saved={props.saved}
          order={order}
          stock={tips?.stock}
          facts={detail}
          loot={loot}
          strings={strings}
          quality={quality}
        />
      )}
      {detail?.craft === undefined ? null : (
        <div className="grid gap-1 border-t border-w3-frame pt-2">
          <h5 className={SECTION_HEADING}>{t("catalog.crafts")}</h5>
          <ul>
            <RefLine item={detail.craft.crafted} strings={strings} />
          </ul>
          {detail.craft.crafted.facts === undefined ? null : (
            <Facts
              facts={detail.craft.crafted.facts}
              span={props.span}
              loot={loot}
              strings={strings}
            />
          )}
          <h5 className={SECTION_HEADING}>{t("catalog.ingredients")}</h5>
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
  const { t } = useTranslation();
  const result = useDataAtom(gwentAtom);
  const gwent = successOf(result);
  const card = gwent?.cards.find((each) => each.item === props.item);
  if (gwent === undefined || card === undefined) {
    return (
      <p role="status">
        {gwent === undefined && !isSettledFailure(result)
          ? t("catalog.loading")
          : t("catalog.detailsUnavailable")}
      </p>
    );
  }
  return <GwentCardTip card={card} gwent={gwent} strings={props.strings} />;
}
