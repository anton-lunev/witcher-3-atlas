import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cn } from "cn";
import { Option, Schema } from "effect";
import type OlMap from "ol/Map";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import { DialogTrigger } from "../components/ui/dialog.tsx";
import {
  DEFAULT_LOCALE,
  entryAtom,
  failureOf,
  featuresAtom,
  interiorsAtom,
  isSettledFailure,
  legendAtom,
  questsAtom,
  regionAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { featureLabel, regionName } from "../data/names.ts";
import { regionNamesAtom } from "../data/region-names.ts";
import {
  QuestId,
  type Feature,
  type FeatureId,
  type FloorId,
  type ObjectiveId,
} from "../data/schema.ts";
import { FloorPreview } from "../interiors/FloorPreview.tsx";
import { FootprintLayer } from "../interiors/FootprintLayer.tsx";
import { InteriorDialog } from "../interiors/InteriorDialog.tsx";
import { IndoorMaps } from "../interiors/IndoorMaps.tsx";
import { InteriorsToggle } from "../interiors/InteriorsToggle.tsx";
import { shownLevelsAtom } from "../interiors/indoor-state.ts";
import { findPlan, indoorLevel, settlementCaves, stopOf } from "../interiors/plans.ts";
import { useIndoorFloor } from "../interiors/useIndoorFloor.ts";
import { entranceFloors, findFloor } from "../interiors/model.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { countFeatures } from "../map/filters.ts";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { moveTo, prefersReducedMotion } from "../map/motion.ts";
import { usePinArt } from "../map/pin-art.ts";
import type { PreviewTarget } from "../map/selection.ts";
import { floorMarkers, mapMarkers, type Focus } from "../quests/model.ts";
import { ObjectiveLayer } from "../quests/ObjectiveLayer.tsx";
import { QuestPanel } from "../quests/QuestPanel.tsx";
import { QuestTracker, TrackerTitle } from "../quests/QuestTracker.tsx";
import { MapShortcuts } from "../shortcuts/MapShortcuts.tsx";
import { shortcuts } from "../shortcuts/registry.ts";
import { ShortcutHelp, ShortcutHintBar } from "../shortcuts/ShortcutHelp.tsx";
import { ShortcutsProvider } from "../shortcuts/ShortcutsProvider.tsx";
import { useShortcutAria } from "../shortcuts/useShortcutAria.ts";
import {
  filtersAtom,
  interiorsOnMapAtom,
  lastViewAtom,
  spoilersAtom,
} from "../state/preferences.ts";
import { cameraOf, useRegionParam, useRegionSearch } from "../state/url.ts";
import { PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { usePixelRatio } from "../ui/gameUi.tsx";
import { MapFilters } from "../ui/MapFilters.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { RegionName } from "../ui/RegionName.tsx";
import { SearchBox } from "../ui/SearchBox.tsx";
import { WorldViewLink } from "../ui/WorldViewLink.tsx";

const MAP_SCREEN = "lg:fixed lg:inset-0";
// Tall phones keep the map fixed under the page, so an opened panel or a scroll cannot move it
// away; short and landscape ones keep it in the scrolling column (docs/ui.md §9.4).
const MAP_BOX =
  "relative h-w3-mobile-map overflow-hidden phone-map:fixed phone-map:inset-x-0 phone-map:bottom-0 phone-map:z-25 phone-map:h-w3-phone-map phone-map:border-t phone-map:bg-w3-screen lg:absolute lg:inset-0 lg:h-auto";
const STAGE = "max-lg:contents lg:pointer-events-none lg:absolute lg:inset-0 lg:overflow-hidden";
const PART = "pointer-events-auto z-10 px-2.5 lg:absolute lg:px-0";
const STATE = `${MAP_SCREEN} flex h-w3-mobile-map items-center justify-center p-2.5 lg:h-auto`;
const DESKTOP = "(min-width: 64rem)";
const isDesktop = () => matchMedia(DESKTOP).matches;
const WORLD_MAP_KEY = shortcuts.find((shortcut) => shortcut.id === "worldMap")?.hotkey;

function subscribeDesktop(change: () => void): () => void {
  const media = matchMedia(DESKTOP);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

function revealOnPhone(card: HTMLElement | null): void {
  if (card === null || isDesktop()) return;
  card.scrollIntoView({
    block: "nearest",
    behavior: prefersReducedMotion() ? "instant" : "smooth",
  });
}

const revealParentOnPhone = (child: HTMLElement | null) =>
  revealOnPhone(child?.parentElement ?? null);

// Shared with the card to clear the legend's focus outline (docs/ui.md §6.8).
const JOURNAL_WIDTH =
  "lg:max-w-[calc(100%-var(--spacing-w3-left-clearance)-var(--spacing-w3-journal-right))]";
const TRACKER_GRID = [
  "lg:col-span-2 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:grid lg:grid-cols-subgrid lg:grid-rows-subgrid",
  "lg:[&>[data-part=tracker-body]]:contents",
  "lg:[&_[data-part=tracker-title]]:col-start-2 lg:[&_[data-part=tracker-title]]:row-start-1 lg:[&_[data-part=tracker-title]]:justify-self-end",
  "lg:[&_[data-part=tracker-objectives]]:col-span-2 lg:[&_[data-part=tracker-objectives]]:col-start-1 lg:[&_[data-part=tracker-objectives]]:row-start-2",
  "lg:[&_[data-part=tracker-objectives]]:min-h-0 lg:[&_[data-part=tracker-objectives]]:min-w-0 lg:[&_[data-part=tracker-objectives]]:overflow-x-hidden lg:[&_[data-part=tracker-objectives]]:overflow-y-auto",
  "lg:[&_[data-part=tracker-objectives]>li>*]:max-w-full",
].join(" ");

function RegionPage(): ReactNode {
  const { t } = useTranslation();
  const id = useRegionParam();
  const result = useDataAtom(regionAtom(id));
  const entry = useDataAtom(entryAtom);
  const stringsResult = useDataAtom(stringsAtom(DEFAULT_LOCALE));
  const featuresResult = useDataAtom(featuresAtom(id));
  const index = successOf(useDataAtom(interiorsAtom(id)));
  const questsResult = useDataAtom(questsAtom(id));
  const quests = successOf(questsResult);
  const legend = successOf(useDataAtom(legendAtom));
  const art = usePinArt(id, usePixelRatio());
  const filters = useAtomValue(filtersAtom);
  const indoorMaps = useAtomValue(interiorsOnMapAtom);
  const shownLevels = useAtomValue(shownLevelsAtom);
  const spoilers = useAtomValue(spoilersAtom);
  const [lastView, setLastView] = useAtom(lastViewAtom(id));
  const [map, setMap] = useState<OlMap>();
  const [preview, setPreview] = useState<Pick<PreviewTarget, "floor" | "pinned">>();
  const previewPosition = useRef<Pick<PreviewTarget, "clientX" | "clientY">>({
    clientX: 0,
    clientY: 0,
  });
  const searchField = useRef<HTMLInputElement>(null);
  const ariaKeys = useShortcutAria();
  const navigate = useNavigate();
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpReturnFocus, setHelpReturnFocus] = useState<HTMLElement>();
  const floorReturnFocus = useRef<HTMLElement | null>(null);
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useState(isDesktop);
  const journalBox = useRef<HTMLDivElement>(null);
  const journalPanel = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const { search, setSearch, historyState, openFloor, closeFloor } = useRegionSearch();
  const { labels, searchEntries } = useAtomValue(regionNamesAtom(id));
  const strings = successOf(stringsResult);

  const region = successOf(result);
  const features = successOf(featuresResult)?.features;
  const selected = features?.find((feature) => feature.id === search.sel);
  const selectedLabel =
    selected === undefined ? undefined : featureLabel(selected, strings, legend);
  const indoor = useIndoorFloor({
    index,
    map,
    features,
    selected: selected?.id,
    labelOf: (feature) => featureLabel(feature, strings, legend),
    artOf: (pinType) => art?.symbols.get(pinType),
  });
  const journalClearance = questsOpen && selectedLabel !== undefined;
  // Reflowing card titles and actions change the journal's clearance.
  useLayoutEffect(() => {
    const journal = journalBox.current;
    const card = cardBox.current;
    if (!journalClearance || journal === null || card === null) return;
    const property = "--w3-quest-card-height";
    const measure = () =>
      journal.style.setProperty(property, `${Math.ceil(card.getBoundingClientRect().height)}px`);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(card);
    return () => {
      observer.disconnect();
      journal.style.removeProperty(property);
    };
  }, [journalClearance, region, search.sel]);

  if (region === undefined) {
    if (!isSettledFailure(result)) {
      return (
        <div className={STATE}>
          <p className="text-w3-body w3-type-body">{t("region.loading")}</p>
        </div>
      );
    }
    // A listed manifest that returns 404 is treated as a failed load.
    const notFound = failureOf(result)?._tag === "ManifestNotListedError";
    return (
      <div className={STATE}>
        <MessagePanel>
          <h2>{notFound ? t("region.notFound") : t("region.loadFailed")}</h2>
          {notFound ? (
            <Button render={<Link to="/" />} className={TEXT_BUTTON}>
              {t("nav.home")}
            </Button>
          ) : null}
        </MessagePanel>
      </div>
    );
  }

  const listed = successOf(entry)?.regions.find((candidate) => candidate.id === id);
  const name = listed === undefined ? id : regionName(listed, strings);
  const camera = cameraOf(search);
  const restored = camera === undefined ? lastView : undefined;
  const quest = quests?.quests.find(({ id }) => id === search.quest);
  const revealed = quest !== undefined && spoilers.includes(quest.id);
  const tracking = !questsOpen && quest !== undefined;
  const questLoadFailed = isSettledFailure(questsResult);
  const interiors = index?.interiors ?? [];
  const selectQuest = (quest: QuestId | undefined) =>
    setSearch(
      { quest, sel: undefined, floor: undefined },
      { state: { focusedObjective: undefined } },
    );
  const focusObjective = ({ x, y, sel }: Focus, focusedObjective?: ObjectiveId) =>
    setSearch(
      { x, y, res: camera?.res ?? map?.getView().getResolution(), sel, floor: undefined },
      { state: { focusedObjective } },
    );
  const floors = index === undefined ? new Map<FeatureId, FloorId>() : entranceFloors(index);
  const selectedFloor = selected === undefined ? undefined : floors.get(selected.id);
  const pinLevels = new Map(
    (features ?? []).flatMap((feature) => {
      const at =
        index === undefined || feature.floorId === undefined
          ? undefined
          : indoorLevel(index, feature.floorId);
      return at === undefined
        ? []
        : [[feature.id, { plan: at.plan.id, level: at.level, number: at.number }] as const];
    }),
  );
  const indoorPins = {
    levelOf: (feature: { readonly id: FeatureId }) => pinLevels.get(feature.id),
    shown: shownLevels,
  };
  // With indoor maps, choosing an indoor pin puts its floor in the URL, so the map draws its level;
  // so does an entrance of a cave under a town, which zoom alone never draws (docs/ui.md, 6.17).
  const townCaveFloor = (feature: Feature) => {
    const floor = floors.get(feature.id);
    const plan = index === undefined || floor === undefined ? undefined : findPlan(index, floor);
    return plan !== undefined && index !== undefined && settlementCaves(index).has(plan.id)
      ? floor
      : undefined;
  };
  const select = (feature: Feature) => {
    const floor = indoorMaps ? (feature.floorId ?? townCaveFloor(feature)) : undefined;
    setSearch(floor === undefined ? { sel: feature.id } : { sel: feature.id, floor }, {
      replace: true,
      state: { floorOpened: false },
    });
  };
  const { open } = indoor;
  // Back and Forward bypass the map's preview handlers.
  if (open !== undefined && preview !== undefined) setPreview(undefined);
  const previewFloor =
    index === undefined || preview === undefined ? undefined : findFloor(index, preview.floor);
  // The preview numbers floors as the dialog does, by the plan's choices.
  const previewPlan =
    index === undefined || preview === undefined ? undefined : findPlan(index, preview.floor);
  const focusSearch = () => searchField.current?.focus();
  const toggleFilters = () => setFiltersOpen((open) => !open);
  const toggleQuests = () => {
    if (questsOpen && journalPanel.current?.contains(document.activeElement)) {
      journalBox.current
        ?.querySelector<HTMLElement>('[data-slot="collapsible-trigger"]')
        ?.focus({ preventScroll: true });
    }
    setQuestsOpen(!questsOpen);
  };
  const showHelp = () => {
    const focused = document.activeElement;
    setHelpReturnFocus(
      focused instanceof HTMLElement && focused !== document.body ? focused : undefined,
    );
    setHelpOpen(true);
  };
  const clearSelection = () => {
    if (cardBox.current?.contains(document.activeElement))
      map?.getTargetElement()?.focus({ preventScroll: true });
    setSearch({ sel: undefined }, { replace: true });
  };
  const previewShown = previewFloor !== undefined;
  const dialogOpen = open !== undefined || helpOpen;
  let close: (() => void) | undefined;
  // Leave Escape to the preview's document listener while it is shown.
  if (!dialogOpen && !previewShown) {
    if (selected !== undefined) close = clearSelection;
    else if (!desktop && filtersOpen) close = () => setFiltersOpen(false);
    else if (search.sel !== undefined) close = clearSelection;
  }

  return (
    <div className={`${MAP_SCREEN} flex flex-col gap-2.5 max-lg:pt-2.5 lg:block`}>
      <MapShortcuts
        handlers={{
          search: dialogOpen ? undefined : focusSearch,
          searchPalette: dialogOpen ? undefined : focusSearch,
          close,
          filters: dialogOpen || desktop ? undefined : toggleFilters,
          floorDown: helpOpen ? undefined : indoor.floorDown,
          floorUp: helpOpen ? undefined : indoor.floorUp,
          help: dialogOpen ? undefined : showHelp,
          quests: dialogOpen || quests === undefined ? undefined : toggleQuests,
          // Desktop only: below it the page scrolls with Space. The library leaves Space to a focused
          // button or field; a focused link keeps it too.
          worldMap:
            dialogOpen || !desktop
              ? undefined
              : () => {
                  if (document.activeElement?.closest("a[href]") === null)
                    void navigate({ to: "/" });
                },
        }}
      />
      <div className={STAGE}>
        {/* One row on a phone, so the map keeps its height. */}
        <div className="flex flex-wrap items-start justify-between gap-y-2.5 lg:contents">
          <div className={`${PART} lg:top-1.75 lg:left-15`}>
            <RegionName name={name} />
          </div>
          {/* The game's World Map button, at the top right at every desktop width (docs/ui.md §6.16). */}
          <div className={`${PART} lg:top-1.75 lg:right-14`}>
            <WorldViewLink
              hotkey={ariaKeys(["worldMap"]) === undefined ? undefined : WORLD_MAP_KEY}
              keyShortcuts={desktop ? ariaKeys(["worldMap"]) : undefined}
              className="h-12"
            />
          </div>
        </div>
        <div
          className={`${PART} z-11 lg:top-17 lg:left-15 lg:w-w3-legend-wide lg:[--search-results-max-height:var(--spacing-w3-search-results)] lg:**:data-[slot=autocomplete-content]:bg-w3-screen`}
        >
          <SearchBox
            ref={searchField}
            keyShortcuts={ariaKeys(["search", "searchPalette"])}
            entries={searchEntries}
            onChoose={(entry) => {
              if (entry.kind === "quest") {
                const chosen = Schema.decodeOption(QuestId)(entry.id);
                if (Option.isSome(chosen)) {
                  selectQuest(chosen.value);
                  setQuestsOpen(true);
                }
                return;
              }
              const feature = features?.find((candidate) => candidate.id === entry.id);
              if (feature === undefined) return;
              select(feature);
              if (map !== undefined)
                moveTo(map.getView(), [feature.position.x, feature.position.y]);
            }}
          />
        </div>
        <Collapsible
          ref={journalBox}
          open={questsOpen}
          onOpenChange={setQuestsOpen}
          className={`${PART} ${JOURNAL_WIDTH} flex min-w-0 flex-col gap-2.5 lg:pointer-events-none lg:top-16.25 lg:right-w3-journal-right lg:bottom-w3-journal-bottom lg:items-end ${tracking ? "lg:grid lg:w-166.5 lg:grid-cols-[1fr_auto] lg:grid-rows-[var(--spacing-w3-tracker-title)_minmax(0,1fr)] lg:gap-x-2.5" : ""} ${journalClearance ? "lg:max-[1914px]:bottom-[max(var(--spacing-w3-journal-bottom),calc(var(--spacing-w3-card-bottom)+var(--w3-quest-card-height)+var(--spacing-w3-edge-gutter)))]" : ""}`}
        >
          {/* A ref that changes on opening runs once per opening, after the panel is laid out. */}
          <div
            ref={questsOpen ? revealParentOnPhone : undefined}
            className="pointer-events-auto lg:z-1 lg:col-start-1 lg:row-start-1 lg:justify-self-end"
          >
            <TrackerTitle title={t("quests.heading")} toggle={{ keys: ariaKeys(["quests"]) }} />
          </div>
          {/* The outgoing panel must leave the tracker grid while UI SDK finishes closing. */}
          {quests !== undefined ? (
            <CollapsiblePanel
              ref={journalPanel}
              keepMounted
              className="contents data-closed:hidden"
            >
              <QuestPanel
                quests={quests}
                strings={strings}
                interiors={interiors}
                selected={search.quest}
                onSelect={selectQuest}
                onFocus={focusObjective}
              />
            </CollapsiblePanel>
          ) : null}
          {tracking ? (
            <QuestTracker
              quest={quest}
              strings={strings}
              interiors={interiors}
              revealed={revealed}
              highlighted={historyState?.focusedObjective}
              onFocus={focusObjective}
              className={TRACKER_GRID}
            />
          ) : null}
          {questLoadFailed ? (
            <div className="pointer-events-auto">
              <MessagePanel>
                <p>
                  {failureOf(questsResult)?._tag === "ManifestNotListedError"
                    ? t("region.notFound")
                    : t("region.loadFailed")}
                </p>
              </MessagePanel>
            </div>
          ) : null}
        </Collapsible>
        <Collapsible
          open={desktop || filtersOpen}
          onOpenChange={setFiltersOpen}
          className="contents"
        >
          <div className={`${PART} lg:hidden`}>
            <CollapsibleTrigger
              render={
                <button type="button" className={cn(buttonVariants({ className: TEXT_BUTTON }))} />
              }
              aria-keyshortcuts={ariaKeys(["filters"])}
            >
              {t("filters.heading")}
            </CollapsibleTrigger>
          </div>
          <CollapsiblePanel
            keepMounted
            render={<section aria-label={t("filters.heading")} />}
            className={`${PART} lg:bottom-46.25 lg:left-15`}
          >
            <div
              ref={filtersOpen ? revealOnPhone : undefined}
              className={`${PANEL} relative mx-auto max-h-72 w-full max-w-w3-legend overflow-hidden phone-map:max-h-w3-phone-panel lg:max-h-w3-legend-desktop lg:w-w3-legend-wide lg:max-w-none`}
            >
              <div className="max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 [scrollbar-color:var(--w3-scroll-thumb-inner)_var(--w3-scroll-track)] [scrollbar-width:thin]">
                <MapFilters
                  legend={legend}
                  strings={strings}
                  counts={countFeatures(features ?? [], filters)}
                  art={art}
                />
              </div>
            </div>
          </CollapsiblePanel>
        </Collapsible>
      </div>
      <div className={MAP_BOX}>
        <AtlasMap
          region={region}
          camera={camera ?? restored}
          onMapReady={setMap}
          onCameraChange={(next) => {
            setSearch(next, { replace: true });
            setLastView(next);
          }}
        >
          {index === undefined ? null : (
            <FootprintLayer index={index} hovered={previewFloor?.floor.id} />
          )}
          {index === undefined ? null : (
            <IndoorMaps
              index={index}
              baseUrl={region.baseUrl}
              selectedFloor={selected?.floorId ?? selectedFloor}
            />
          )}
          {features === undefined ? null : (
            <FeatureLayer
              features={features}
              filters={filters}
              selected={search.sel}
              art={art}
              labels={labels}
              indoor={indoorPins}
            />
          )}
          {quests === undefined ? null : (
            <ObjectiveLayer
              markers={mapMarkers(
                quests.quests,
                search.quest,
                spoilers,
                filters.hiddenQuestTypes ?? [],
              )}
            />
          )}
          {open === undefined ? (
            <MapInteractions
              floorOf={(feature) => floors.get(feature)}
              onSelect={(id) => {
                const feature = features?.find((candidate) => candidate.id === id);
                if (feature === undefined) setSearch({ sel: id }, { replace: true });
                else select(feature);
              }}
              onOpen={indoor.openFloor}
              onPreview={(target) => {
                if (target === undefined || indoor.previewQuiet(target.floor)) {
                  setPreview(undefined);
                  // A tap on a drawn plan has no preview to show, so it opens the plan.
                  if (target?.pinned === true) indoor.openFloor(target.floor);
                  return;
                }
                const { floor, pinned, clientX, clientY } = target;
                previewPosition.current = { clientX, clientY };
                setPreview((current) =>
                  current?.floor === floor && current.pinned === pinned
                    ? current
                    : { floor, pinned },
                );
              }}
              onEnter={() => {
                if (selectedFloor !== undefined) openFloor(selectedFloor);
              }}
            />
          ) : null}
        </AtlasMap>
      </div>
      <div className={STAGE}>
        <div aria-hidden="true" className="absolute inset-0 w3-vignette max-lg:hidden" />
        {dialogOpen ? null : <ShortcutHintBar />}
        <div
          className={`${PART} flex flex-col items-start gap-2.5 lg:bottom-17 lg:left-12 lg:gap-1.25`}
        >
          <ShortcutHelp
            open={helpOpen}
            onOpen={() => {
              setHelpReturnFocus(undefined);
              setHelpOpen(true);
            }}
            onClose={() => setHelpOpen(false)}
            returnFocus={helpReturnFocus}
            trigger={
              <DialogTrigger
                render={
                  <button
                    type="button"
                    className={cn(
                      buttonVariants({
                        variant: "outline",
                        className: `${TEXT_BUTTON} w-34 max-w-full dark:bg-w3-panel lg:min-h-8.5`,
                      }),
                    )}
                  />
                }
                aria-keyshortcuts={ariaKeys(["help"])}
              >
                {t("shortcuts.open")}
              </DialogTrigger>
            }
          />
          <InteriorsToggle />
        </div>
        {/* Keying by selection reveals each new card on phones. */}
        {selectedLabel === undefined ? null : (
          <div
            key={search.sel}
            ref={cardBox}
            className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))] lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
          >
            <FeatureCard
              ref={revealOnPhone}
              title={selectedLabel}
              feature={selected}
              onOpen={
                selectedFloor === undefined
                  ? undefined
                  : (event) => {
                      floorReturnFocus.current = event.currentTarget;
                      openFloor(selectedFloor);
                    }
              }
              onClose={clearSelection}
            />
          </div>
        )}
        {open === undefined && preview !== undefined && previewFloor !== undefined ? (
          <FloorPreview
            key={preview.floor}
            found={
              previewPlan === undefined
                ? previewFloor
                : { ...previewFloor, number: stopOf(previewPlan, preview.floor) + 1 }
            }
            total={previewPlan?.stops.length}
            baseUrl={region.baseUrl}
            position={previewPosition}
            pinned={preview.pinned}
            onOpen={() => openFloor(preview.floor)}
          />
        ) : null}
      </div>
      <InteriorDialog
        open={open}
        baseUrl={region.baseUrl}
        name={indoor.name}
        markers={quest === undefined ? undefined : floorMarkers(quest, revealed, strings)}
        index={index}
        entrances={indoor.entrances}
        pins={indoor.pins}
        onPin={indoor.showPin}
        onFloorChange={indoor.changeFloor}
        onClose={closeFloor}
        finalFocus={() => {
          const opener = floorReturnFocus.current;
          floorReturnFocus.current = null;
          return opener?.isConnected ? opener : map?.getTargetElement();
        }}
      />
    </div>
  );
}

// Hotkeys load with this route. The home page has none, so the library stays out of the entry.
export function Region(): ReactNode {
  return (
    <ShortcutsProvider>
      <RegionPage />
    </ShortcutsProvider>
  );
}
