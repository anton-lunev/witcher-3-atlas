import { Button } from "@ui-sdk/react/button";
import {
  Drawer,
  DrawerContent,
  DrawerHandle,
  DrawerTitle,
  type SnapPoint,
} from "@ui-sdk/react/drawer";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/react/tabs";
import { SearchIcon, XIcon } from "lucide-react";
import {
  Activity,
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
import { PANEL_GLASS } from "./classes.ts";

// The panels below 64 rem: one top row over the map, and the card, filters, journal and Gwent cards
// as tabs in a bottom sheet (upright) or a side panel (turned), docs/ui.md section 9.4.
export type PanelTab = "card" | "quests" | "filters" | "gwent" | "items";

// Section 9.4: the peek shows the handle and the tabs, as --spacing-w3-sheet-peek.
export const PEEK: SnapPoint = "6.5rem";
export const HALF: SnapPoint = 0.5;
const SNAP_POINTS: Array<SnapPoint> = [PEEK, HALF, 1];

const ICON_BUTTON = `${PANEL_GLASS} w3-sel-map grid size-12 shrink-0 cursor-pointer place-items-center text-w3-muted transition-colors ease-out hover:bg-w3-row-hover hover:text-w3-bright`;
// The game menu's tab: its label colour at rest, its band and a black label when selected, no pulse
// and widths from the labels, not the selection, so a change of tab moves nothing (docs/ui.md section 12).
// In the 20 rem side panel five labels fit with a smaller type and half the inset (§9.4).
const TAB =
  "w3-tab flex h-10 pointer-coarse:h-11 min-w-0 flex-auto cursor-pointer items-center justify-center px-2 side:px-1 pt-px text-w3-arrow-tab w3-type-panel-tab transition-colors ease-out not-aria-selected:hover:bg-w3-row-hover not-aria-selected:hover:text-w3-bright aria-selected:text-black";
// Glass over the map like the panel it opens; inside the phone's glass sheet it takes the plain fill (docs/ui.md §4.2).
// In the side panel, labels too long for one row wrap to a second; elsewhere a panel or the sheet's
// peek sits one tab row below.
const TAB_LIST = `${PANEL_GLASS} flex shrink-0 side:flex-wrap gap-1 p-1`;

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
              if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
              if (event.target instanceof HTMLInputElement && event.target.value === "") {
                event.stopPropagation();
                close();
              }
            }}
          >
            {props.search}
          </div>
          <Button aria-label={t("layout.closeSearch")} className={ICON_BUTTON} onClick={close}>
            <XIcon aria-hidden="true" className="size-5" />
          </Button>
        </>
      ) : (
        <>
          <div className="flex min-w-0 flex-1 items-start gap-1">{props.start}</div>
          <Button
            ref={opener}
            aria-label={t("layout.openSearch")}
            className={ICON_BUTTON}
            onClick={() => props.onSearchOpenChange(true)}
          >
            <SearchIcon aria-hidden="true" className="size-5" />
          </Button>
        </>
      )}
    </div>
  );
}

export function PanelTabs(props: {
  readonly value: PanelTab;
  // Also on a press of the tab already chosen, which raises a resting sheet.
  readonly onValueChange: (tab: PanelTab) => void;
  // Focus entering a tab's content, which a resting sheet hides below the screen.
  readonly onPanelFocus?: () => void;
  readonly questKeys?: string | undefined;
  readonly filterKeys?: string | undefined;
  readonly card: ReactNode;
  readonly quests: ReactNode;
  readonly filters: ReactNode;
  // Absent when the atlas has no Gwent cards.
  readonly gwent?: ReactNode;
  // Absent when the atlas has no search file.
  readonly items?: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  // The negative margin and padding leave room for a focused row's outline inside the scroller.
  const scroll =
    "-m-1 min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-y-contain p-1 w3-scroll not-[[data-selected]]:hidden";
  return (
    <Tabs
      value={props.value}
      onValueChange={(tab) => {
        if (tab !== null) props.onValueChange(tab);
      }}
      className="flex min-h-0 flex-1 flex-col gap-2.5"
    >
      <TabsList aria-label={t("layout.choose")} className={TAB_LIST}>
        {props.card === undefined ? null : (
          <TabsTab value="card" className={TAB} onClick={() => props.onValueChange("card")}>
            <span className="truncate">{t("layout.card")}</span>
          </TabsTab>
        )}
        <TabsTab
          value="filters"
          aria-keyshortcuts={props.filterKeys}
          className={TAB}
          onClick={() => props.onValueChange("filters")}
        >
          <span className="truncate">{t("filters.heading")}</span>
        </TabsTab>
        <TabsTab
          value="quests"
          aria-keyshortcuts={props.questKeys}
          className={TAB}
          onClick={() => props.onValueChange("quests")}
        >
          <span className="truncate">{t("layout.quests")}</span>
        </TabsTab>
        {props.gwent === undefined ? null : (
          <TabsTab value="gwent" className={TAB} onClick={() => props.onValueChange("gwent")}>
            <span className="truncate">{t("gwent.checklist.tab")}</span>
          </TabsTab>
        )}
        {props.items === undefined ? null : (
          <TabsTab value="items" className={TAB} onClick={() => props.onValueChange("items")}>
            <span className="truncate">{t("items.browse.tab")}</span>
          </TabsTab>
        )}
      </TabsList>
      {props.card === undefined ? null : (
        <TabsPanel value="card" keepMounted className={scroll} onFocus={props.onPanelFocus}>
          {props.card}
        </TabsPanel>
      )}
      <KeptPanel
        value="quests"
        shown={props.value === "quests"}
        onFocus={props.onPanelFocus}
        // The other panels' 4 px of focus room; the journal scrolls inside its own box.
        className="-m-1 flex min-h-0 flex-1 flex-col not-[[data-selected]]:hidden"
      >
        {props.quests}
      </KeptPanel>
      <KeptPanel
        value="filters"
        shown={props.value === "filters"}
        className={scroll}
        onFocus={props.onPanelFocus}
      >
        {props.filters}
      </KeptPanel>
      {props.gwent === undefined ? null : (
        <KeptPanel
          value="gwent"
          shown={props.value === "gwent"}
          className={scroll}
          onFocus={props.onPanelFocus}
        >
          {props.gwent}
        </KeptPanel>
      )}
      {props.items === undefined ? null : (
        <KeptPanel
          value="items"
          shown={props.value === "items"}
          className={scroll}
          onFocus={props.onPanelFocus}
        >
          {props.items}
        </KeptPanel>
      )}
    </Tabs>
  );
}

export function PanelSheet(props: {
  readonly snap: SnapPoint;
  readonly onSnapChange: (snap: SnapPoint) => void;
  // The page's Escape: the drawer takes every Escape inside it, even when it is not dismissible.
  readonly onEscape: (() => void) | undefined;
  readonly children: ReactNode;
}): ReactNode {
  const { t } = useTranslation();
  return (
    // Always open and never modal: the map stays usable beside it, and it rests at its peek.
    <Drawer
      open
      modal={false}
      dismissible={false}
      driver="pointer"
      expandOnScroll
      snapPoints={SNAP_POINTS}
      snapPoint={props.snap}
      onSnapPointChange={props.onSnapChange}
    >
      <DrawerContent
        initialFocus="none"
        onKeyDownCapture={(event) => {
          const own = event.target instanceof Element && event.target.closest('[role="dialog"]');
          if (
            event.key !== "Escape" ||
            event.nativeEvent.isComposing ||
            props.onEscape === undefined ||
            own !== event.currentTarget
          )
            return;
          event.preventDefault();
          event.stopPropagation();
          props.onEscape();
        }}
        className="flex h-[calc(100dvh-var(--spacing-w3-top-row))] w-full flex-col w3-frame w3-glass px-2.5"
      >
        {/* The drawer keeps its full height for its snap points, but what it holds ends at the
            screen's bottom, so a scroller's last row can scroll into view at every height. */}
        <div
          className={`flex min-h-0 flex-1 flex-col gap-2.5 pb-2.5 ${props.snap === PEEK ? "max-h-w3-sheet-peek" : props.snap === HALF ? "max-h-[50dvh]" : ""}`}
        >
          <DrawerTitle className="sr-only">{t("layout.panels")}</DrawerTitle>
          <DrawerHandle
            aria-label={t("layout.handle")}
            className="-mb-2.5 grid h-11 w-full shrink-0 cursor-grab place-items-center text-w3-muted hover:text-w3-bright"
          >
            <span aria-hidden="true" className="h-1 w-12 rounded-full bg-current" />
          </DrawerHandle>
          {props.children}
        </div>
      </DrawerContent>
    </Drawer>
  );
}

// The desktop left column's panel: Filters, Quest journal, Gwent cards and Items as tabs over one panel
// (docs/ui.md section 9.2). A press of the open tab closes the panel, as the Filters toggle did.
export function LeftPanel(props: {
  readonly value: LeftTab;
  readonly open: boolean;
  readonly onChoose: (tab: LeftTab) => void;
  readonly questKeys?: string | undefined;
  readonly filters: ReactNode;
  readonly quests: ReactNode;
  // Absent when the atlas has no Gwent cards.
  readonly gwent?: ReactNode;
  // Absent when the atlas has no search file.
  readonly items?: ReactNode;
  readonly listRef?: Ref<HTMLDivElement>;
  readonly listClassName: string;
  readonly panelClassName: string;
}): ReactNode {
  const { t } = useTranslation();
  const value =
    (props.gwent === undefined && props.value === "gwent") ||
    (props.items === undefined && props.value === "items")
      ? "filters"
      : props.value;
  const tab = (id: LeftTab, label: string, keys?: string) => (
    <TabsTab
      value={id}
      aria-keyshortcuts={keys}
      aria-expanded={id === value ? props.open : undefined}
      className={TAB}
      onClick={() => props.onChoose(id)}
    >
      <span className="truncate">{label}</span>
    </TabsTab>
  );
  const panel = (id: LeftTab, content: ReactNode) => (
    <KeptPanel
      value={id}
      shown={props.open && id === value}
      data-map-cover="left"
      className={`${props.panelClassName} ${props.open ? "not-[[data-selected]]:hidden" : "hidden"}`}
    >
      {content}
    </KeptPanel>
  );
  return (
    // A closed panel selects no tab: the SDK drops a setValue of the selected value, so an
    // agent's choice of the closed panel's tab has to be a change to reopen it.
    <Tabs
      value={props.open ? value : null}
      onValueChange={(next) => {
        // The bridge puts a closed panel back to no tab after it looked behind one.
        if (next === null) {
          if (props.open) props.onChoose(value);
        } else if (next !== value || !props.open) props.onChoose(next);
      }}
      className="contents"
    >
      <TabsList
        ref={props.listRef}
        data-map-cover="left"
        aria-label={t("layout.choose")}
        className={`${TAB_LIST} ${props.listClassName}`}
      >
        {tab("filters", t("filters.heading"))}
        {tab("quests", t("quests.heading"), props.questKeys)}
        {props.gwent === undefined ? null : tab("gwent", t("gwent.checklist.heading"))}
        {props.items === undefined ? null : tab("items", t("items.browse.heading"))}
      </TabsList>
      {panel("filters", props.filters)}
      {panel("quests", props.quests)}
      {props.gwent === undefined ? null : panel("gwent", props.gwent)}
      {props.items === undefined ? null : panel("items", props.items)}
    </Tabs>
  );
}

// A hidden tab stays in the page under a hidden <Activity>: its state is kept, its effects stop and
// it renders at idle priority (docs/ui.md 9.2, Hidden tabs).
function KeptPanel({
  shown,
  children,
  ...rest
}: Omit<ComponentProps<typeof TabsPanel>, "children"> & {
  readonly shown: boolean;
  readonly children: ReactNode;
}): ReactNode {
  const panel = useRef<HTMLDivElement>(null);
  return (
    <TabsPanel ref={panel} keepMounted {...rest}>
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
      let tries = 0;
      const restore = () => {
        kept.box.scrollTop = kept.top;
        if (kept.box.scrollTop !== kept.top && ++tries < 3) frame = requestAnimationFrame(restore);
      };
      restore();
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
