import { isDismissKey } from "../shortcuts/escape.ts";
import type { SnapPoint } from "@ui-sdk/react/drawer";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { SearchIcon, XIcon } from "lucide-react";
import {
  Activity,
  use,
  useEffect,
  useLayoutEffect,
  useRef,
  type ComponentProps,
  type ReactNode,
  type Ref,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import type { LeftTab } from "../state/preferences.ts";
import { RegistryContext } from "@effect/atom-react";
import {
  activeLocaleAtom,
  catalogStringsAtom,
  itemCatalogAtom,
  pinSymbolsAtom,
  bestiaryAtom,
  lootAtom,
} from "../data/atlas-data.ts";
import { onIntent } from "../data/prefetch.ts";
import { gwentAtom } from "../gwent/gwent-data.ts";
import {
  loadBestiary,
  loadFilters,
  loadGuide,
  loadGwent,
  loadJournal,
  loadSearchBox,
} from "./panel-loaders.ts";
import { prepareItem, warm } from "./prepare.ts";
import { Button } from "../components/ui/button.tsx";
import { CONTROL_FRAME } from "./classes.ts";

// The panels below 64 rem: one top row over the map, and the card, filters, journal and Gwent cards
// as tabs in a bottom sheet (upright) or a side panel (turned), docs/ui.md section 9.4.
export type PanelTab = "card" | LeftTab;

// Section 9.4: the peek shows the handle and the tabs, as --spacing-w3-sheet-peek.
export const PEEK: SnapPoint = "6.5rem";
export const HALF: SnapPoint = 0.5;

// The game menu's tab: its label colour at rest, its band and a black label when selected, no pulse
// and widths from the labels, not the selection, so a change of tab moves nothing (docs/ui.md section 12).
const TAB =
  "w3-tab flex h-10 pointer-coarse:h-11 min-w-0 pointer-coarse:min-w-11 flex-auto portrait:shrink-0 portrait:basis-[min-content] cursor-pointer items-center justify-center px-1 lg:min-w-min pt-px text-center text-w3-control-text w3-type-panel-tab transition-colors ease-out not-aria-selected:hover:bg-w3-row-hover not-aria-selected:hover:text-w3-bright aria-selected:text-black";
const TAB_LABEL = "min-w-0 wrap-break-word leading-none lg:wrap-normal";
// In the side panel, labels too long for one row wrap to a second; elsewhere a panel or the sheet's
// peek sits one tab row below.
const TAB_LIST =
  "-m-px flex gap-1 overflow-x-auto overscroll-x-contain scroll-px-1 p-1 [scrollbar-width:none] side:flex-wrap";

// Focus can move before a deferred panel is selected. Keep the sheet itself still.
const TAB_SCROLL = { block: "nearest", inline: "nearest", container: "nearest" } as const;

function TabStrip({
  frameClassName = "",
  ...props
}: ComponentProps<typeof TabsList> & { readonly frameClassName?: string }): ReactNode {
  return (
    <div className={`${CONTROL_FRAME} min-w-0 shrink-0 ${frameClassName}`}>
      <TabsList
        {...props}
        className={TAB_LIST}
        onFocus={({ target }) => target.scrollIntoView(TAB_SCROLL)}
      />
    </div>
  );
}

export function MapTopRow(props: {
  readonly start: ReactNode;
  readonly search: ReactNode;
  readonly searchOpen: boolean;
  readonly onSearchOpenChange: (open: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  const opener = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  // Closing unmounts the focused field or button, so focus that fell to the page returns to the opener.
  useEffect(() => {
    if (wasOpen.current && !props.searchOpen && document.activeElement === document.body)
      opener.current?.focus();
    wasOpen.current = props.searchOpen;
  }, [props.searchOpen]);
  const close = () => props.onSearchOpenChange(false);
  return (
    <div className="flex min-w-0 items-start gap-1">
      {props.searchOpen ? (
        <>
          <div
            className="min-w-0 flex-1"
            onKeyDown={(event) => {
              // The field's own Escape empties it first; an empty field's Escape closes the search.
              if (!isDismissKey(event.nativeEvent)) return;
              if (event.target instanceof HTMLInputElement && event.target.value === "") {
                event.stopPropagation();
                close();
              }
            }}
          >
            {props.search}
          </div>
          <Button aria-label={t("layout.closeSearch")} variant="tile" onClick={close}>
            <XIcon aria-hidden="true" className="size-5" />
          </Button>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 items-start gap-1">{props.start}</div>
          <Button
            ref={opener}
            {...onIntent(() => warm(loadSearchBox()))}
            aria-label={t("layout.openSearch")}
            variant="tile"
            onClick={() => props.onSearchOpenChange(true)}
          >
            <SearchIcon aria-hidden="true" className="size-5" />
          </Button>
        </>
      )}
    </div>
  );
}

function useTabIntent() {
  const registry = use(RegistryContext);
  return (id: LeftTab) =>
    onIntent(() => {
      if (id === "filters") warm(loadFilters());
      else if (id === "guide") warm(loadGuide());
      else if (id === "quests") warm(loadJournal());
      else if (id === "gwent") {
        warm(loadGwent());
        registry.get(gwentAtom);
      } else if (id === "items") {
        prepareItem(registry);
        registry.get(itemCatalogAtom);
        registry.get(catalogStringsAtom(registry.get(activeLocaleAtom)));
      } else if (id === "bestiary") {
        warm(loadBestiary());
        registry.get(pinSymbolsAtom);
        registry.get(bestiaryAtom);
        registry.get(lootAtom);
      }
    });
}

interface PanelSlots {
  readonly pending?: LeftTab | undefined;
  readonly listRef?: Ref<HTMLDivElement>;
  readonly questKeys?: string | undefined;
  readonly filterKeys?: string | undefined;
  readonly quests: ReactNode;
  readonly filters: ReactNode;
  readonly gwent?: ReactNode;
  readonly items?: ReactNode;
  readonly bestiary?: ReactNode;
  readonly guide?: ReactNode;
}

function hasPanel(id: LeftTab, content: ReactNode): boolean {
  return id === "filters" || id === "quests" || content !== undefined;
}

function isDeferredTab(tab: PanelTab | null): tab is LeftTab {
  return (
    tab === "filters" ||
    tab === "guide" ||
    tab === "items" ||
    tab === "bestiary" ||
    tab === "gwent" ||
    tab === "quests"
  );
}

function PanelButton({
  children,
  ...props
}: Omit<ComponentProps<typeof TabsTab>, "children" | "className"> & {
  readonly children: string;
}): ReactNode {
  return (
    <TabsTab {...props} className={TAB}>
      <span className={TAB_LABEL}>{children}</span>
    </TabsTab>
  );
}

export function PanelTabs(
  props: PanelSlots & {
    readonly value: PanelTab;
    // A second press of the current tab raises a resting sheet.
    readonly onValueChange: (tab: PanelTab) => void;
    readonly onPanelFocus?: () => void;
    readonly card: ReactNode;
  },
): ReactNode {
  const { t } = useTranslation();
  const intent = useTabIntent();
  const tab = (value: PanelTab) => ({
    ...(isDeferredTab(value)
      ? { ...intent(value), "aria-busy": props.pending === value || undefined }
      : {}),
    value,
    onClick: () => props.onValueChange(value),
  });
  // The negative margin and padding leave room for a focused row's outline inside the scroller.
  const scroll =
    "-m-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain p-1 w3-scroll not-[[data-selected]]:hidden";
  const panel = {
    active: props.value,
    pending: props.pending,
    onFocus: props.onPanelFocus,
    className: scroll,
  };
  return (
    <Tabs
      value={props.value}
      onValueChange={(tab, details) => {
        // The controlled selection waits for the requested panel to be readable.
        if (isDeferredTab(tab)) details.cancel();
        if (tab !== null) props.onValueChange(tab);
      }}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-2.5"
    >
      <TabStrip ref={props.listRef} aria-label={t("layout.choose")}>
        {props.card === undefined ? null : (
          <PanelButton {...tab("card")}>{t("layout.card")}</PanelButton>
        )}
        <PanelButton {...tab("filters")} aria-keyshortcuts={props.filterKeys}>
          {t("filters.heading")}
        </PanelButton>
        <PanelButton {...tab("quests")} aria-keyshortcuts={props.questKeys}>
          {t("layout.quests")}
        </PanelButton>
        {props.gwent === undefined ? null : (
          <PanelButton {...tab("gwent")}>{t("gwent.checklist.tab")}</PanelButton>
        )}
        {props.items === undefined ? null : (
          <PanelButton {...tab("items")}>{t("items.browse.tab")}</PanelButton>
        )}
        {props.bestiary === undefined ? null : (
          <PanelButton {...tab("bestiary")}>{t("monster.browse.tab")}</PanelButton>
        )}
        {props.guide === undefined ? null : (
          <PanelButton {...tab("guide")}>{t("seo.guide.tab")}</PanelButton>
        )}
      </TabStrip>
      {props.card === undefined ? null : (
        <TabsPanel value="card" keepMounted className={scroll} onFocus={props.onPanelFocus}>
          {props.card}
        </TabsPanel>
      )}
      <KeptPanel
        {...panel}
        value="quests"
        className="-m-1 flex min-h-0 flex-1 flex-col not-[[data-selected]]:hidden"
      >
        {props.quests}
      </KeptPanel>
      <KeptPanel {...panel} value="filters">
        {props.filters}
      </KeptPanel>
      <KeptPanel {...panel} value="gwent">
        {props.gwent}
      </KeptPanel>
      <KeptPanel {...panel} value="items">
        {props.items}
      </KeptPanel>
      <KeptPanel {...panel} value="bestiary">
        {props.bestiary}
      </KeptPanel>
      <KeptPanel {...panel} value="guide">
        {props.guide}
      </KeptPanel>
    </Tabs>
  );
}

// The desktop left column's panel: Filters, Quest journal, Gwent cards and Items as tabs over one panel
// (docs/ui.md section 9.2). A press of the open tab closes the panel, as the Filters toggle did.
export function LeftPanel({
  listRef,
  ...props
}: PanelSlots & {
  readonly value: LeftTab;
  readonly open: boolean;
  readonly onChoose: (tab: LeftTab) => void;
  readonly listClassName: string;
  readonly panelClassName: string;
}): ReactNode {
  const { t } = useTranslation();
  const value = hasPanel(props.value, props[props.value]) ? props.value : "filters";
  const intent = useTabIntent();
  const tab = (id: LeftTab) => ({
    ...intent(id),
    "aria-busy": props.pending === id || undefined,
    value: id,
    "aria-expanded": id === value ? props.open : undefined,
    onClick: () => props.onChoose(id),
  });
  const panel = {
    pending: props.pending,
    active: props.open ? value : null,
    "data-map-cover": "left",
    className: `${props.panelClassName} ${props.open ? "not-[[data-selected]]:hidden" : "hidden"}`,
  };
  return (
    // A closed panel selects no tab: the SDK drops a setValue of the selected value, so an
    // agent's choice of the closed panel's tab has to be a change to reopen it.
    <Tabs
      value={panel.active}
      onValueChange={(next, details) => {
        if (isDeferredTab(next)) details.cancel();
        // The bridge puts a closed panel back to no tab after it looked behind one.
        if (next === null) {
          if (props.open) props.onChoose(value);
        } else if (next !== value || !props.open) props.onChoose(next);
      }}
      className="contents"
    >
      <TabStrip
        ref={listRef}
        data-map-cover="left"
        aria-label={t("layout.choose")}
        frameClassName={props.listClassName}
      >
        <PanelButton {...tab("filters")} aria-keyshortcuts={props.filterKeys}>
          {t("filters.heading")}
        </PanelButton>
        <PanelButton {...tab("quests")} aria-keyshortcuts={props.questKeys}>
          {t("quests.heading")}
        </PanelButton>
        {props.gwent === undefined ? null : (
          <PanelButton {...tab("gwent")}>{t("gwent.checklist.heading")}</PanelButton>
        )}
        {props.items === undefined ? null : (
          <PanelButton {...tab("items")}>{t("items.browse.heading")}</PanelButton>
        )}
        {props.bestiary === undefined ? null : (
          <PanelButton {...tab("bestiary")}>{t("monster.browse.tab")}</PanelButton>
        )}
        {props.guide === undefined ? null : (
          <PanelButton {...tab("guide")}>{t("seo.guide.tab")}</PanelButton>
        )}
      </TabStrip>
      <KeptPanel {...panel} value="filters">
        {props.filters}
      </KeptPanel>
      <KeptPanel {...panel} value="quests">
        {props.quests}
      </KeptPanel>
      <KeptPanel {...panel} value="gwent">
        {props.gwent}
      </KeptPanel>
      <KeptPanel {...panel} value="items">
        {props.items}
      </KeptPanel>
      <KeptPanel {...panel} value="bestiary">
        {props.bestiary}
      </KeptPanel>
      <KeptPanel {...panel} value="guide">
        {props.guide}
      </KeptPanel>
    </Tabs>
  );
}

// A hidden tab stays in the page under a hidden <Activity>: its state is kept, its effects stop and
// it renders at idle priority (docs/ui.md 9.2, Hidden tabs).
function KeptPanel({
  active,
  pending,
  value,
  children,
  ...rest
}: Omit<ComponentProps<typeof TabsPanel>, "children" | "value"> & {
  readonly value: LeftTab;
  readonly active: PanelTab | null;
  readonly pending: LeftTab | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  if (!hasPanel(value, children)) return null;
  const shown = active === value;
  const busy = shown && pending !== undefined;
  return (
    <TabsPanel
      ref={panel}
      value={value}
      keepMounted
      {...rest}
      inert={busy && pending !== value}
      aria-busy={busy || undefined}
    >
      <Activity mode={shown ? "visible" : "hidden"}>
        <KeptScroll panel={panel}>{children}</KeptScroll>
      </Activity>
    </TabsPanel>
  );
}

// `display: none` drops a box's scroll position, so the last scroll in the tab is put back when it
// shows: the effect runs again each time the Activity becomes visible.
function KeptScroll(props: {
  readonly panel: RefObject<HTMLDivElement | null>;
  readonly children: ReactNode;
}): ReactNode {
  const last = useRef<{ readonly box: Element; readonly top: number }>(undefined);
  useLayoutEffect(() => {
    const panel = props.panel.current;
    if (panel === null) return;
    const kept = last.current;
    let frame = 0;
    if (kept !== undefined && panel.contains(kept.box)) {
      // A `content-visibility: auto` list has no height until the next frame lays it out, which
      // clamps the first try (the Gwent decks), so it is tried again for two frames.
      const restore = (tries: number) => {
        kept.box.scrollTop = kept.top;
        if (kept.box.scrollTop !== kept.top && tries < 2)
          frame = requestAnimationFrame(() => restore(tries + 1));
      };
      restore(0);
    }
    const save = (event: Event) => {
      if (event.target instanceof Element)
        last.current = { box: event.target, top: event.target.scrollTop };
    };
    panel.addEventListener("scroll", save, { capture: true, passive: true });
    return () => {
      cancelAnimationFrame(frame);
      panel.removeEventListener("scroll", save, { capture: true });
    };
  }, [props.panel]);
  return props.children;
}
