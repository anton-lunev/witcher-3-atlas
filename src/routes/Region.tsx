import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cn } from "cn";
import { Option, Schema } from "effect";
import { memoize } from "effect/Function";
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
import {
  CONTAINER_PIN,
  containerName,
  featureId,
  herbName,
  merchantKindName,
  merchantName,
  merchantPosition,
} from "../data/catalog.ts";
import { phaseId, useCatalog } from "../data/useCatalog.ts";
import { regionNamesAtom } from "../data/region-names.ts";
import {
  QuestId,
  type Feature,
  type FeatureId,
  type FloorId,
  type InteriorIndex,
  type ObjectiveId,
} from "../data/schema.ts";
import { FloorPreview } from "../interiors/FloorPreview.tsx";
import { FootprintLayer } from "../interiors/FootprintLayer.tsx";
import { InteriorDialog } from "../interiors/InteriorDialog.tsx";
import { IndoorMaps } from "../interiors/IndoorMaps.tsx";
import { InteriorsToggle } from "../interiors/InteriorsToggle.tsx";
import { shownLevelsAtom } from "../interiors/indoor-state.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION } from "../interiors/overlay.ts";
import { findPlan, indoorAt, isBuilding, settlementCaves, stopOf } from "../interiors/plans.ts";
import { useIndoorFloor } from "../interiors/useIndoorFloor.ts";
import { entranceFloors, findFloor } from "../interiors/model.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { countFeatures, OWN_SWITCH_FILTERS } from "../map/filters.ts";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { moveTo, prefersReducedMotion } from "../map/motion.ts";
import { usePinArt } from "../map/pin-art.ts";
import { RegionOverview } from "../map/RegionOverview.tsx";
import type { PreviewTarget } from "../map/selection.ts";
import { floorMarkers, mapMarkers, type Focus } from "../quests/model.ts";
import { ObjectiveLayer } from "../quests/ObjectiveLayer.tsx";
import { QuestPanel } from "../quests/QuestPanel.tsx";
import { QuestTracker, TrackerTitle } from "../quests/QuestTracker.tsx";
import { MapShortcuts } from "../shortcuts/MapShortcuts.tsx";
import { shortcuts } from "../shortcuts/registry.ts";
import { ShortcutCheckRow, ShortcutHelp, ShortcutHintBar } from "../shortcuts/ShortcutHelp.tsx";
import { ShortcutsProvider } from "../shortcuts/ShortcutsProvider.tsx";
import { useShortcutAria } from "../shortcuts/useShortcutAria.ts";
import { FeatureProgressAliases, progressKeyOf } from "../state/feature-progress.ts";
import {
  DEFAULT_FILTERS,
  filtersAtom,
  interiorsOnMapAtom,
  lastViewAtom,
  placeNamesAtom,
  spoilersAtom,
} from "../state/preferences.ts";
import {
  found,
  objectiveProgressKey,
  questProgressKey,
  toggleFound,
  type Progress,
} from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { cameraOf, useRegionParam, useRegionSearch } from "../state/url.ts";
import { PANEL, TEXT_BUTTON } from "../ui/classes.ts";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { ContainerContents, MerchantDetails } from "../ui/CatalogDetails.tsx";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { pairedMerchantOf, withoutPairedPlayers } from "../gwent/pairing.ts";
import { CatalogFilters } from "../ui/CatalogFilters.tsx";
import { formatNumber } from "../i18n/numbers.ts";
import { usePixelRatio } from "../ui/gameUi.tsx";
import { MapFilters } from "../ui/MapFilters.tsx";
import { PinCycles } from "../ui/PinCycler.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { ProgressNotice } from "../ui/ProgressNotice.tsx";
import { ProgressSettings } from "../ui/ProgressSettings.tsx";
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
const EMPTY_PINS: ReadonlyArray<Feature> = [];
const NOTABLE_ROW = [CONTAINER_PIN];
const NO_ROWS: ReadonlyArray<string> = [];
const withCatalogPins = memoize((features: ReadonlyArray<Feature>) =>
  memoize((pins: ReadonlyArray<Feature>) => features.concat(pins)),
);
const indoorLevels = memoize(
  (index: InteriorIndex) => (feature: Feature) => indoorAt(index, feature.floorId),
);
const noIndoorLevel = () => undefined;
const regionsWithContainerProgress = memoize(
  (progress: Progress) =>
    new Set(
      Object.keys(progress.entries).flatMap((key) => {
        const slash = key.indexOf("/");
        return key.startsWith("container:") && slash !== -1
          ? [key.slice("container:".length, slash)]
          : [];
      }),
    ),
);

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
  const { t, i18n } = useTranslation();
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
  const storage = useAtomValue(progressStorageAtom);
  const progress = storage.progress;
  const editProgress = useAtomValue(editProgressAtom);
  const indoorMaps = useAtomValue(interiorsOnMapAtom);
  const [placeNames, setPlaceNames] = useAtom(placeNamesAtom);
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
  const [progressOpen, setProgressOpen] = useState(false);
  const [helpReturnFocus, setHelpReturnFocus] = useState<HTMLElement>();
  const floorReturnFocus = useRef<HTMLElement | null>(null);
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useState(isDesktop);
  const journalBox = useRef<HTMLDivElement>(null);
  const journalPanel = useRef<HTMLDivElement>(null);
  const [cardBox, setCardBox] = useState<HTMLDivElement | null>(null);
  const { search, setSearch, historyState, openFloor, closeFloor } = useRegionSearch();
  const { labels, searchEntries } = useAtomValue(regionNamesAtom(id));
  const strings = successOf(stringsResult);
  const region = successOf(result);
  const features = successOf(featuresResult)?.features;
  const selected = features?.find((feature) => feature.id === search.sel);
  const indoor = useIndoorFloor({
    index,
    map,
    features,
    selected: selected?.id,
    labelOf: (feature) => featureLabel(feature, strings, legend),
    artOf: (pinType) => art?.symbols.get(pinType),
  });
  const catalog = useCatalog(
    id,
    search.sel,
    strings,
    indoor.open !== undefined,
    regionsWithContainerProgress(progress).has(id),
  );
  const vendor = catalog.vendor?.merchant;
  const gwent = successOf(useDataAtom(gwentAtom));
  const plant = catalog.herb;
  const kind = catalog.container?.container.kind;
  const selectedLabel =
    selected !== undefined
      ? featureLabel(selected, strings, legend)
      : vendor !== undefined && catalog.merchants !== undefined
        ? merchantName(vendor, catalog.merchants, strings)
        : plant !== undefined
          ? herbName(plant.kind, strings)
          : kind !== undefined
            ? containerName(kind)
            : catalog.wantsContainer
              ? t("catalog.kind.other")
              : undefined;
  // A container kind is the atlas's own word, not a name a guide has a page for.
  const guideTitle =
    selected !== undefined || vendor !== undefined || plant !== undefined
      ? selectedLabel
      : undefined;
  const mapPins = withCatalogPins(
    withoutPairedPlayers(features ?? EMPTY_PINS, gwent, catalog.merchants, filters),
  )(catalog.pins);
  const featureKey = (id: FeatureId) => progressKeyOf(catalog.progressAliases, id);
  const selectedKey =
    search.sel !== undefined &&
    (selected !== undefined ||
      plant !== undefined ||
      vendor !== undefined ||
      catalog.container !== undefined)
      ? featureKey(search.sel)
      : undefined;
  const pinById = (id: string | undefined): Feature | undefined =>
    id === undefined
      ? undefined
      : (mapPins.find((pin) => pin.id === id) ??
        catalog.extraContainers.find((pin) => pin.id === id) ??
        catalog.herbPins.find((pin) => pin.id === id) ??
        catalog.selectionPins.find((pin) => pin.id === id));
  const searchItems = new Map(searchEntries.map((entry) => [entry.id, entry]));
  for (const container of catalog.searchContainers) {
    const existing = searchItems.get(container.id);
    searchItems.set(
      container.id,
      existing === undefined ? container : { ...existing, aliases: container.text },
    );
  }
  const catalogSearch =
    catalog.searchContainers.length +
      catalog.searchMerchants.length +
      catalog.searchHerbs.length ===
    0
      ? searchEntries
      : [...searchItems.values(), ...catalog.searchMerchants, ...catalog.searchHerbs];
  const journalClearance = questsOpen && selectedLabel !== undefined;
  // Reflowing card titles and actions change the journal's clearance.
  useLayoutEffect(() => {
    const journal = journalBox.current;
    const card = cardBox;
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
  }, [journalClearance, cardBox]);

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
  const focusedObjective = quest?.objectives.find(
    ({ id }) => id === historyState?.focusedObjective,
  );
  const shortcutKey =
    focusedObjective !== undefined
      ? objectiveProgressKey(focusedObjective.id)
      : (selectedKey ?? (quest === undefined ? undefined : questProgressKey(quest.id)));
  const progressShortcut = ariaKeys(["markFound"]);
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
  const containerFloor = catalog.container?.container.floor;
  const selectedFloor =
    (selected === undefined ? undefined : (floors.get(selected.id) ?? selected.floorId)) ??
    plant?.floorId ??
    catalog.vendor?.phase.interior?.floorId ??
    (containerFloor === undefined
      ? undefined
      : catalog.container?.file.floors[containerFloor]?.floor);
  const floor =
    selectedFloor === undefined || index === undefined
      ? undefined
      : findFloor(index, selectedFloor);
  const indoorPins = {
    levelOf: index === undefined ? noIndoorLevel : indoorLevels(index),
    shown: shownLevels,
  };
  // With indoor maps, choosing an indoor pin puts its floor in the URL, so the map draws its level;
  // so does an entrance of a cave under a town, which zoom alone never draws (docs/ui.md, 6.17).
  const townCaveFloor = (feature: Pick<Feature, "id">) => {
    const floor = floors.get(feature.id);
    const plan = index === undefined || floor === undefined ? undefined : findPlan(index, floor);
    return plan !== undefined && index !== undefined && settlementCaves(index).has(plan.id)
      ? floor
      : undefined;
  };
  const selectPin = (
    feature: Pick<Feature, "id" | "position" | "floorId">,
    move = true,
    fromDialog = false,
  ) => {
    const floor = indoorMaps ? (feature.floorId ?? townCaveFloor(feature)) : undefined;
    setSearch(
      floor === undefined && !fromDialog ? { sel: feature.id } : { sel: feature.id, floor },
      {
        replace: true,
        state: { floorOpened: false, focusedObjective: undefined },
      },
    );
    if (move && map !== undefined) moveTo(map.getView(), [feature.position.x, feature.position.y]);
  };
  const selectMerchant = (position: number) => {
    if (vendor === undefined) return;
    const merchantId = phaseId(vendor, position);
    const phase = catalog.merchantPhases.get(merchantId)?.phase;
    const at = phase === undefined ? undefined : merchantPosition(phase.location);
    if (at === undefined) return;
    const floor = phase?.interior?.floorId;
    selectPin({ id: merchantId, position: at, ...(floor === undefined ? {} : { floorId: floor }) });
  };
  const jumpToPin = (feature: Feature) => {
    const floor = feature.floorId ?? floors.get(feature.id);
    const view = map?.getView();
    view?.cancelAnimations();
    if (floor === undefined) {
      selectPin(feature);
      return;
    }
    const plan = index === undefined ? undefined : findPlan(index, floor);
    const limit =
      plan !== undefined && isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION;
    const pictured = plan?.levels.some((level) => level.some(({ id }) => id === floor)) === true;
    if (indoorMaps && pictured && (view === undefined || view.getMinResolution() <= limit)) {
      const resolution = view?.getResolution();
      if (resolution !== undefined && resolution > limit) view?.setResolution(limit);
      selectPin({ ...feature, floorId: floor });
    } else {
      if (view !== undefined) moveTo(view, [feature.position.x, feature.position.y]);
      indoor.openFloor(floor, feature.id);
    }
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
    if (cardBox?.contains(document.activeElement))
      map?.getTargetElement()?.focus({ preventScroll: true });
    setSearch({ sel: undefined }, { replace: true, state: { focusedObjective: undefined } });
  };
  const previewShown = previewFloor !== undefined;
  const dialogOpen = open !== undefined || helpOpen || progressOpen;
  let close: (() => void) | undefined;
  // Leave Escape to the preview's document listener while it is shown.
  if (!dialogOpen && !previewShown) {
    if (selected !== undefined) close = clearSelection;
    else if (!desktop && filtersOpen) close = () => setFiltersOpen(false);
    else if (search.sel !== undefined) close = clearSelection;
  }

  const screen = (
    <div
      className={`${MAP_SCREEN} flex flex-col gap-2.5 max-lg:pt-2.5 lg:block lg:[--spacing-w3-left-clearance:calc(--spacing(16)+var(--spacing-w3-legend-wide)+var(--spacing-w3-edge-gutter))] lg:has-[[data-overview-viewport]]:[--spacing-w3-journal-bottom:--spacing(66)] 2xl:[--spacing-w3-legend-wide:--spacing(157)]`}
    >
      <MapShortcuts
        handlers={{
          search: dialogOpen ? undefined : focusSearch,
          searchPalette: dialogOpen ? undefined : focusSearch,
          close,
          filters: dialogOpen || desktop ? undefined : toggleFilters,
          floorDown: helpOpen || progressOpen ? undefined : indoor.floorDown,
          floorUp: helpOpen || progressOpen ? undefined : indoor.floorUp,
          help: dialogOpen ? undefined : showHelp,
          quests: dialogOpen || quests === undefined ? undefined : toggleQuests,
          markFound:
            dialogOpen ||
            shortcutKey === undefined ||
            !storage.writable ||
            Object.hasOwn(storage.unreadable, shortcutKey)
              ? undefined
              : () => void editProgress?.((current) => toggleFound(current, shortcutKey)),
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
        <ProgressNotice
          className={`${PART} bg-w3-panel-solid py-1 text-center lg:top-2 lg:left-1/2 lg:max-w-w3-legend-wide lg:-translate-x-1/2 lg:px-2`}
        />
        <div className="flex flex-wrap items-start justify-between gap-y-2.5 lg:contents">
          <div className={`${PART} lg:top-1.75 lg:left-15`}>
            <RegionName name={name} />
          </div>
          <div className={`${PART} lg:top-1.75 lg:right-14`}>
            <WorldViewLink
              hotkey={ariaKeys(["worldMap"]) === undefined ? undefined : WORLD_MAP_KEY}
              keyShortcuts={desktop ? ariaKeys(["worldMap"]) : undefined}
              className="h-12"
            />
          </div>
        </div>
        <div
          className={`${PART} z-11 lg:top-17 lg:left-15 lg:w-(--spacing-w3-legend-wide) lg:[--search-results-max-height:var(--spacing-w3-search-results)] lg:**:data-[slot=autocomplete-content]:bg-w3-screen`}
        >
          <SearchBox
            ref={searchField}
            keyShortcuts={ariaKeys(["search", "searchPalette"])}
            entries={catalogSearch}
            onChoose={(entry) => {
              if (entry.kind === "quest") {
                const chosen = Schema.decodeOption(QuestId)(entry.id);
                if (Option.isSome(chosen)) {
                  selectQuest(chosen.value);
                  setQuestsOpen(true);
                }
                return;
              }
              if (entry.kind === "herb") {
                const point = catalog.selectHerb(entry.id);
                if (point !== undefined) {
                  const { floorId, ...place } = point;
                  selectPin({ ...place, ...(floorId === undefined ? {} : { floorId }) });
                }
                return;
              }
              const feature =
                pinById(entry.id) ?? pinById(pairedMerchantOf(gwent, featureId(entry.id)));
              if (feature !== undefined) selectPin(feature);
              else {
                const id = catalog.searchMerchants.find((merchant) => merchant.id === entry.id)?.id;
                if (id !== undefined) setSearch({ sel: featureId(id) }, { replace: true });
              }
            }}
          />
        </div>
        <Collapsible
          ref={journalBox}
          open={questsOpen}
          onOpenChange={setQuestsOpen}
          className={`${PART} ${JOURNAL_WIDTH} flex min-w-0 flex-col gap-2.5 lg:pointer-events-none lg:top-16.25 lg:right-w3-journal-right lg:bottom-(--spacing-w3-journal-bottom) lg:items-end ${tracking ? "lg:grid lg:w-166.5 lg:grid-cols-[1fr_auto] lg:grid-rows-[var(--spacing-w3-tracker-title)_minmax(0,1fr)] lg:gap-x-2.5" : ""} ${journalClearance ? "lg:max-[1914px]:bottom-[max(var(--spacing-w3-journal-bottom),calc(var(--spacing-w3-card-bottom)+var(--w3-quest-card-height)+var(--spacing-w3-edge-gutter)))]" : ""}`}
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
                progressShortcut={shortcutKey === selectedKey ? undefined : progressShortcut}
                focusedObjective={focusedObjective?.id}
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
              className={`${PANEL} relative mx-auto max-h-72 w-full max-w-w3-legend overflow-hidden phone-map:max-h-w3-phone-panel lg:max-h-w3-legend-desktop lg:w-(--spacing-w3-legend-wide) lg:max-w-none`}
            >
              <div
                className={cn(
                  "max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 [scrollbar-color:var(--w3-scroll-thumb-inner)_var(--w3-scroll-track)] [scrollbar-width:thin]",
                  (catalog.hasContainers ||
                    catalog.herbs !== undefined ||
                    catalog.merchants !== undefined) &&
                    "lg:pb-6",
                )}
              >
                <PinCycles
                  regional={features ?? EMPTY_PINS}
                  merchant={catalog.pins}
                  selected={search.sel}
                  centre={() => map?.getView().getCenter() ?? [camera?.x ?? 0, camera?.y ?? 0]}
                  jump={jumpToPin}
                >
                  <MapFilters
                    legend={legend}
                    strings={strings}
                    counts={countFeatures(features ?? [], filters, (id) =>
                      found(progress, featureKey(id)),
                    )}
                    art={art}
                    quests={quests}
                    settings={
                      <ProgressSettings
                        atlas={successOf(entry)}
                        open={progressOpen}
                        onOpenChange={setProgressOpen}
                      />
                    }
                    catalog={<CatalogFilters catalog={catalog} strings={strings} art={art} />}
                    catalogPinTypes={catalog.notableContainers > 0 ? NOTABLE_ROW : NO_ROWS}
                    onResetCatalog={catalog.reset}
                  />
                </PinCycles>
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
              features={mapPins}
              filters={filters}
              selected={search.sel}
              art={art}
              labels={labels}
              placeNames={placeNames}
              indoor={indoorPins}
            />
          )}
          {catalog.herbPins.length === 0 ? null : (
            <FeatureLayer
              features={catalog.herbPins}
              filters={DEFAULT_FILTERS}
              selected={search.sel}
              art={art}
              labels={catalog.herbLabels}
              indoor={indoorPins}
              forceGrouping
            />
          )}
          {catalog.extraContainers.length === 0 ? null : (
            <FeatureLayer
              features={catalog.extraContainers}
              filters={OWN_SWITCH_FILTERS}
              selected={search.sel}
              art={art}
              labels={catalog.herbLabels}
              indoor={indoorPins}
              forceGrouping
            />
          )}
          {catalog.selectionPins.length === 0 ? null : (
            <FeatureLayer
              features={catalog.selectionPins}
              filters={filters}
              selected={search.sel}
              art={art}
              labels={catalog.herbLabels}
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
              ).flatMap((marker) => {
                const key =
                  marker.source === "start"
                    ? questProgressKey(marker.quest)
                    : objectiveProgressKey(marker.source);
                const marked = found(progress, key);
                return marked &&
                  filters.hideFound === true &&
                  marker.source !== focusedObjective?.id
                  ? []
                  : [{ ...marker, found: marked }];
              })}
            />
          )}
          {open === undefined ? (
            <MapInteractions
              floorOf={(feature) => floors.get(feature)}
              onSelect={(id) => {
                const feature = pinById(id);
                if (feature === undefined)
                  setSearch({ sel: id }, { replace: true, state: { focusedObjective: undefined } });
                else selectPin(feature, false);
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
          <RegionOverview region={region} card={cardBox} />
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
          <div className="flex flex-wrap gap-1.25">
            <InteriorsToggle />
            <div className={PANEL}>
              <ShortcutCheckRow
                label={t("filters.placeNames")}
                checked={placeNames}
                onChange={setPlaceNames}
              />
            </div>
          </div>
        </div>
        {/* Keying by selection reveals each new card on phones. */}
        {selectedLabel === undefined ? null : (
          <div
            key={vendor?.id ?? search.sel}
            ref={setCardBox}
            className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-h-[calc(100dvh-var(--spacing-w3-card-bottom)-var(--spacing-w3-edge-gutter))] lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))] lg:overflow-y-auto lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
          >
            <FeatureCard
              ref={revealOnPhone}
              title={selectedLabel}
              feature={selected}
              merchant={vendor?.id}
              guideTitle={guideTitle}
              progressKey={selectedKey}
              progressShortcut={shortcutKey === selectedKey ? progressShortcut : undefined}
              details={
                vendor === undefined && !catalog.wantsContainer && plant === undefined ? null : (
                  <div
                    data-details
                    className="mt-4 grid max-h-56 gap-2 overflow-y-auto overscroll-y-contain px-3.5 text-w3-body w3-type-counter phone-map:max-h-64 lg:max-h-72"
                  >
                    {floor === undefined ? null : (
                      <p>
                        {t("catalog.floor", {
                          name: t("interior.title"),
                          number: formatNumber(floor.number, i18n.language),
                        })}
                      </p>
                    )}
                    {vendor === undefined ? null : (
                      <MerchantDetails
                        merchant={vendor}
                        phaseNumber={catalog.vendor?.index ?? 0}
                        kind={merchantKindName(vendor.pinType, catalog.merchants, strings)}
                        strings={strings}
                        onPosition={selectMerchant}
                      />
                    )}
                    {!catalog.wantsContainer ? null : (
                      <ContainerContents
                        details={catalog.container}
                        loot={catalog.loot}
                        strings={strings}
                        failed={catalog.failed}
                      />
                    )}
                  </div>
                )
              }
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
        foundOn={catalog.foundOn}
        onFound={(feature) => selectPin(feature, true, true)}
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
  return <FeatureProgressAliases value={catalog.progressAliases}>{screen}</FeatureProgressAliases>;
}

// Hotkeys load with this route. The home page has none, so the library stays out of the entry.
export function Region(): ReactNode {
  return (
    <ShortcutsProvider>
      <RegionPage />
    </ShortcutsProvider>
  );
}
