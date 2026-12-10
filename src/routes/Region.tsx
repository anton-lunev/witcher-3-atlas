import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link, useRouter } from "@tanstack/react-router";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import { cn } from "cn";
import { ChevronDownIcon } from "lucide-react";
import { Option, Schema } from "effect";
import { memoize } from "effect/Function";
import type OlMap from "ol/Map";
import { boundingExtent } from "ol/extent";
import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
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
import { featureLabel, pinTypeLabel, plainGameText, regionName, textOf } from "../data/names.ts";
import {
  CONTAINER_PIN,
  containerDetailsTitle,
  featureId,
  herbName,
  merchantKindName,
  merchantName,
  merchantPosition,
} from "../data/catalog.ts";
import { phaseId, useCatalog, withCatalogSearch } from "../data/useCatalog.ts";
import { regionNamesAtom } from "../data/region-names.ts";
import {
  QuestId,
  type Feature,
  type FeatureId,
  type FloorId,
  type InteriorIndex,
  type ObjectiveId,
  type Quest,
} from "../data/schema.ts";
import { IndoorMaps } from "../interiors/IndoorMaps.tsx";
import { InteriorsToggle } from "../interiors/InteriorsToggle.tsx";
import { shownLevelsAtom } from "../interiors/indoor-state.ts";
import { levelWords } from "../interiors/level-words.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION } from "../interiors/overlay.ts";
import {
  findPlan,
  nearestPlace,
  indoorAt,
  isBuilding,
  nearestLevel,
  settlementCaves,
} from "../interiors/plans.ts";
import { useIndoorFloor } from "../interiors/useIndoorFloor.ts";
import { coveredBoxes, fitOpen, levelAtLeast, showOpen } from "../interiors/go-inside.ts";
import { entranceFloors } from "../interiors/model.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { PIN_ZOOM } from "../map/camera.ts";
import { isFastTravel } from "../map/features.ts";
import { pinsInExtent } from "../map/selection.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { countFeatures, ownSwitchFilters } from "../map/filters.ts";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { moveTo, prefersReducedMotion, zoomBy } from "../map/motion.ts";
import { usePinArt } from "../map/pin-art.ts";
import { RegionOverview } from "../map/RegionOverview.tsx";
import { mapMarkers, markersOnLevels, type Focus } from "../quests/model.ts";
import { ObjectiveLayer } from "../quests/ObjectiveLayer.tsx";
import { QuestPanel } from "../quests/QuestPanel.tsx";
import { QuestStartCard } from "../quests/QuestStartCard.tsx";
import { QuestTracker, TrackerTitle } from "../quests/QuestTracker.tsx";
import { MapShortcuts } from "../shortcuts/MapShortcuts.tsx";
import { ShortcutCheckRow, ShortcutHelp, ShortcutHintBar } from "../shortcuts/ShortcutHelp.tsx";
import { ShortcutsProvider } from "../shortcuts/ShortcutsProvider.tsx";
import { useShortcutAria } from "../shortcuts/useShortcutAria.ts";
import { FeatureProgressAliases, progressKeyOf } from "../state/feature-progress.ts";
import {
  DEFAULT_FILTERS,
  filtersAtom,
  interiorsOnMapAtom,
  lastViewAtom,
  legendOpenAtom,
  placeNamesAtom,
  questJournalAtom,
  spoilersAtom,
} from "../state/preferences.ts";
import {
  found,
  objectiveProgressKey,
  questProgressKey,
  toggleFound,
} from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { cameraOf, useRegionParam, useRegionSearch } from "../state/url.ts";
import { PANEL, PANEL_SOLID, TEXT_BUTTON } from "../ui/classes.ts";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { ContainerContents, MerchantDetails } from "../ui/CatalogDetails.tsx";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { OpenQuest } from "../quests/open-quest.ts";
import { mapSelection, pairedMerchantOf, withoutPairedPlayers } from "../gwent/pairing.ts";
import { CatalogFilters } from "../ui/CatalogFilters.tsx";
import { usePixelRatio } from "../ui/gameUi.tsx";
import { MapFilters } from "../ui/MapFilters.tsx";
import { PinCycles, type StartStop } from "../ui/PinCycler.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { usePageTitle } from "../ui/page-title.ts";
import { ProgressNotice } from "../ui/ProgressNotice.tsx";
import { ProgressSettings } from "../ui/ProgressSettings.tsx";
import { RegionSwitcher } from "../ui/RegionSwitcher.tsx";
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
function subscribeFocus(change: () => void): () => void {
  document.addEventListener("focusin", change);
  document.addEventListener("focusout", change);
  return () => {
    document.removeEventListener("focusin", change);
    document.removeEventListener("focusout", change);
  };
}
function subscribeDesktop(change: () => void): () => void {
  const media = matchMedia(DESKTOP);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

// A card that Back or Forward brings back leaves the page where it is scrolled; the flag is
// spent on that card, and panels never read it.
let traversed = false;
const followTraversal = ({ action }: { readonly action: { readonly type: string } }) => {
  traversed = action.type !== "PUSH" && action.type !== "REPLACE";
};

function revealOnPhone(element: HTMLElement | null): void {
  if (element === null || isDesktop()) return;
  element.scrollIntoView({
    block: "nearest",
    behavior: prefersReducedMotion() ? "instant" : "smooth",
  });
}

function revealCardOnPhone(card: HTMLElement | null): void {
  if (card === null) return;
  if (traversed) traversed = false;
  else revealOnPhone(card);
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
  const searchField = useRef<HTMLInputElement>(null);
  const ariaKeys = useShortcutAria();
  const [helpOpen, setHelpOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [helpReturnFocus, setHelpReturnFocus] = useState<HTMLElement>();
  const desktop = useSyncExternalStore(subscribeDesktop, isDesktop);
  const mapFocused = useSyncExternalStore(
    subscribeFocus,
    () => map !== undefined && document.activeElement === map.getTargetElement(),
  );
  const [pinStatus, setPinStatus] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useAtom(questJournalAtom);
  const [legendOpen, setLegendOpen] = useAtom(legendOpenAtom);
  const journalBox = useRef<HTMLDivElement>(null);
  const journalPanel = useRef<HTMLDivElement>(null);
  const [cardBox, setCardBox] = useState<HTMLDivElement | null>(null);
  const { search, setSearch, historyState } = useRegionSearch();
  const { history } = useRouter();
  useEffect(() => history.subscribe(followTraversal), [history]);
  const { labels, searchEntries } = useAtomValue(regionNamesAtom(id));
  const strings = successOf(stringsResult);
  const region = successOf(result);
  const features = successOf(featuresResult)?.features;
  const selected = features?.find((feature) => feature.id === search.sel);
  const indoor = useIndoorFloor({ index, map });
  const catalog = useCatalog(id, search.sel, strings);
  const vendor = catalog.vendor?.merchant;
  const gwent = successOf(useDataAtom(gwentAtom));
  const plant = catalog.herb;
  const selectedLabel =
    selected !== undefined
      ? featureLabel(selected, strings, legend)
      : vendor !== undefined && catalog.merchants !== undefined
        ? merchantName(vendor, catalog.merchants, strings)
        : plant !== undefined
          ? herbName(plant.kind, strings)
          : catalog.container !== undefined
            ? containerDetailsTitle(catalog.container, strings)
            : catalog.wantsContainer
              ? t("catalog.kind.other")
              : undefined;
  // Guides have pages for game-named things only: a pin type's or container kind's name is not one,
  // nor a name several of the game's characters carry ("Merchant", docs/ui.md §6.8).
  const typeName =
    vendor !== undefined && catalog.merchants !== undefined
      ? merchantKindName(vendor.pinType, catalog.merchants, strings)
      : selected === undefined
        ? undefined
        : pinTypeLabel(selected.pinType, strings, legend);
  const nameStringId = selected?.nameStringId ?? vendor?.nameStringId;
  const gameNamed =
    (nameStringId !== undefined && legend?.sharedNameStringIds?.includes(nameStringId) !== true) ||
    plant !== undefined;
  const guideTitle = gameNamed && selectedLabel !== typeName ? selectedLabel : undefined;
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
  const catalogSearch = withCatalogSearch(searchEntries)(catalog.searchContainers)(
    catalog.searchMerchants,
  )(catalog.searchHerbs);
  // The open quest's own start shows no second card: the journal already holds it.
  const startQuest =
    selectedLabel === undefined && search.start !== search.quest
      ? quests?.quests.find(({ id }) => id === search.start)
      : undefined;
  const selectStart = (start: QuestId) => {
    if (start !== search.quest) {
      setSearch(
        { start },
        { replace: start === search.start, state: { focusedObjective: undefined } },
      );
      return;
    }
    setSearch({ sel: undefined, start: undefined }, { replace: true });
    setQuestsOpen(true);
    // After the journal has opened and laid out its detail.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        journalPanel.current?.querySelector<HTMLElement>("[data-quest-title]")?.focus(),
      ),
    );
  };
  const journalClearance = questsOpen && (selectedLabel !== undefined || startQuest !== undefined);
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
  const listed = successOf(entry)?.regions.find((candidate) => candidate.id === id);
  const name = listed === undefined ? id : regionName(listed, strings);
  const quest = quests?.quests.find(({ id }) => id === search.quest);
  const questTitle = (shown: Quest | undefined) => {
    const raw = textOf(strings, shown?.titleStringId);
    return raw === undefined ? undefined : plainGameText(raw);
  };
  usePageTitle([selectedLabel ?? questTitle(startQuest), questTitle(quest), name]);
  // The place-name zoom, or for an indoor pin the zoom its plan draws at; undefined for an indoor
  // pin without a plan.
  const pinZoom = (feature: Feature): number | undefined => {
    const floor =
      feature.floorId ?? (index === undefined ? undefined : entranceFloors(index).get(feature.id));
    if (floor === undefined) return PIN_ZOOM;
    const plan = index === undefined ? undefined : findPlan(index, floor);
    if (plan === undefined) return undefined;
    return Math.min(PIN_ZOOM, isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION);
  };
  // A link without a camera opens on its pin; with no stored view either, a region whose pins
  // gather in a small part of it opens on them (docs/ui.md section 6.20).
  const opening = useRef(
    cameraOf(search) === undefined
      ? { sel: search.sel, pins: search.sel === undefined && lastView === undefined }
      : undefined,
  );
  const openView = useEffectEvent((ready: OlMap) => {
    const wanted = opening.current;
    if (wanted === undefined || region === undefined || features === undefined) return;
    if (wanted.sel !== undefined) {
      const pin = pinById(wanted.sel);
      if (pin === undefined) return;
      opening.current = undefined;
      showOpen(ready, pin.position, pinZoom(pin) ?? PIN_ZOOM, false);
      return;
    }
    opening.current = undefined;
    if (!wanted.pins || features.length === 0) return;
    const pins = boundingExtent(features.map(({ position }) => [position.x, position.y]));
    const { minX, minY, maxX, maxY } = region.manifest.bounds;
    const [west = 0, south = 0, east = 0, north = 0] = pins;
    if (east - west >= (maxX - minX) / 2 || north - south >= (maxY - minY) / 2) return;
    fitOpen(ready, pins, (fit) => levelAtLeast(ready, Math.max(fit, PIN_ZOOM)), false);
  });
  useEffect(() => {
    if (map !== undefined) openView(map);
  });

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

  const camera = cameraOf(search);
  const restored = camera === undefined ? lastView : undefined;
  const focusedObjective = quest?.objectives.find(
    ({ id }) => id === historyState?.focusedObjective,
  );
  const startKey = startQuest === undefined ? undefined : questProgressKey(startQuest.id);
  const shortcutKey =
    focusedObjective !== undefined
      ? objectiveProgressKey(focusedObjective.id)
      : (selectedKey ?? startKey ?? (quest === undefined ? undefined : questProgressKey(quest.id)));
  const progressShortcut = ariaKeys(["markFound"]);
  // Quests and objectives are done, not found (docs/ui.md §6.18).
  const questTarget =
    focusedObjective !== undefined || (selectedKey === undefined && shortcutKey !== undefined);
  const revealed = quest !== undefined && spoilers.includes(quest.id);
  const tracking = !questsOpen && quest !== undefined;
  const drawnMarkers =
    quests === undefined
      ? []
      : markersOnLevels(
          mapMarkers(quests.quests, search.quest, spoilers, filters.hiddenQuestTypes ?? []),
          (floor) => indoorAt(index, floor),
          shownLevels,
          search.quest,
        ).flatMap((marker) => {
          const key =
            marker.source === "start"
              ? questProgressKey(marker.quest)
              : objectiveProgressKey(marker.source);
          const marked = found(progress, key);
          return marked && filters.hideFound === true && marker.source !== focusedObjective?.id
            ? []
            : [{ ...marker, found: marked }];
        });
  // The quest-type cyclers stop at the starts the map draws, one per quest (docs/ui.md §6.20).
  const startTypes = new Map(quests?.quests.map(({ id, type }) => [id, type]));
  const drawnStarts = new Map<QuestId, StartStop>();
  for (const marker of drawnMarkers) {
    const type = startTypes.get(marker.quest);
    if (marker.source !== "start" || type === undefined || drawnStarts.has(marker.quest)) continue;
    drawnStarts.set(marker.quest, { id: marker.quest, type, position: marker.position });
  }
  const questLoadFailed = isSettledFailure(questsResult);
  const interiors = index?.interiors ?? [];
  const selectQuest = (quest: QuestId | undefined) =>
    setSearch(
      { quest, sel: undefined, start: undefined, floor: undefined },
      { state: { focusedObjective: undefined } },
    );
  // Quest references open the quest in the journal.
  const openQuest = (id: QuestId) => {
    selectQuest(id);
    setQuestsOpen(true);
  };
  const questOpener = (id: QuestId) =>
    quests?.quests.some((each) => each.id === id) === true ? () => openQuest(id) : undefined;
  const focusObjective = ({ x, y, sel }: Focus, focusedObjective?: ObjectiveId) =>
    setSearch(
      { x, y, res: camera?.res ?? map?.getView().getResolution(), sel, floor: undefined },
      { state: { focusedObjective } },
    );
  const floors = index === undefined ? new Map<FeatureId, FloorId>() : entranceFloors(index);
  // A plan takes the name of the signpost or harbour nearest it (docs/ui.md section 6.17).
  const namedPlaces = (features ?? EMPTY_PINS).filter(
    (feature) => isFastTravel(feature.pinType) && feature.nameStringId !== undefined,
  );
  const containerFloor = catalog.container?.container.floor;
  const selectedFloor =
    (selected === undefined ? undefined : (floors.get(selected.id) ?? selected.floorId)) ??
    plant?.floorId ??
    catalog.vendor?.phase.interior?.floorId ??
    (containerFloor === undefined
      ? undefined
      : catalog.container?.file.floors[containerFloor]?.floor);
  // An indoor place's floor in words; an entrance stands outdoors and has none.
  const selectedAt =
    selectedFloor === undefined || (selected !== undefined && floors.has(selected.id))
      ? undefined
      : indoorAt(index, selectedFloor);
  const selectedPlan =
    index === undefined || selectedFloor === undefined ? undefined : findPlan(index, selectedFloor);
  const chosenPlan =
    index === undefined || search.floor === undefined ? undefined : findPlan(index, search.floor);
  // Go inside leaves the card once the user is in the place's plan at its level; a plan drawn by
  // zoom alone keeps it, as Go inside still fits the plan and writes the floor.
  const inside =
    selectedPlan !== undefined &&
    selectedFloor !== undefined &&
    chosenPlan?.id === selectedPlan.id &&
    shownLevels.get(selectedPlan.id) === nearestLevel(selectedPlan, selectedFloor);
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
  // Without indoor maps the interior Go inside drew stays only while the choices are in it.
  const selectPin = (feature: Pick<Feature, "id" | "position" | "floorId">, move = true) => {
    const own = feature.floorId ?? townCaveFloor(feature);
    const ownPlan = index === undefined || own === undefined ? undefined : findPlan(index, own);
    const floor =
      indoorMaps || (ownPlan !== undefined && ownPlan.id === chosenPlan?.id) ? own : undefined;
    setSearch(
      floor === undefined
        ? indoorMaps
          ? { sel: feature.id }
          : { sel: feature.id, floor: undefined }
        : { sel: feature.id, floor },
      // A new selection is a history entry Back undoes (docs/ui.md section 6.12).
      { replace: feature.id === search.sel, state: { focusedObjective: undefined } },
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
  // A stepped-to pin lands in the open map at one zoom rule (docs/ui.md section 6.20); with indoor
  // maps an indoor pin's plan draws there, otherwise it goes inside.
  const jumpToPin = (feature: Feature) => {
    const floor = feature.floorId ?? floors.get(feature.id);
    const limit = pinZoom(feature);
    if (floor === undefined) {
      selectPin(feature, false);
      if (map !== undefined) showOpen(map, feature.position, limit ?? PIN_ZOOM);
    } else if (
      indoorMaps &&
      limit !== undefined &&
      (map === undefined || map.getView().getMinResolution() <= limit)
    ) {
      selectPin({ ...feature, floorId: floor }, false);
      if (map !== undefined) showOpen(map, feature.position, limit);
    } else {
      indoor.goInside(floor, feature.id);
    }
  };
  // The focused map zooms with its own keys.
  const zoomFromKeys = (delta: 1 | -1) => {
    if (map !== undefined && document.activeElement !== map.getTargetElement())
      zoomBy(map.getView(), delta);
  };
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
    setSearch(
      { sel: undefined, start: undefined },
      { replace: true, state: { focusedObjective: undefined } },
    );
  };
  // N and Shift+N on the focused map step through the pins no panel covers, top to bottom, so a
  // card that hides some keeps the others' order (docs/ui.md section 6.12).
  const stepPin = (direction: 1 | -1) => {
    if (map === undefined) return;
    const boxes = coveredBoxes(map);
    const open = (pin: Feature) => {
      const [x = 0, y = 0] = map.getPixelFromCoordinate([pin.position.x, pin.position.y]) ?? [];
      return !boxes.some(
        ([left, top, right, bottom]) => x >= left && x <= right && y >= top && y <= bottom,
      );
    };
    const pins = pinsInExtent(map, map.getView().calculateExtent(map.getSize()))
      .filter(open)
      .toSorted(
        (one, other) =>
          other.position.y - one.position.y ||
          one.position.x - other.position.x ||
          one.id.localeCompare(other.id),
      );
    const at = pins.findIndex(({ id }) => id === search.sel);
    const index =
      at === -1
        ? direction === 1
          ? 0
          : pins.length - 1
        : (at + direction + pins.length) % pins.length;
    const pin = pins[index];
    if (pin === undefined) return;
    selectPin(pin, false);
    setPinStatus(
      t("map.pinStatus", {
        name: featureLabel(pin, strings, legend),
        current: formatNumber(index + 1, i18n.language),
        total: formatNumber(pins.length, i18n.language),
      }),
    );
  };
  const dialogOpen = helpOpen || progressOpen;
  let close: (() => void) | undefined;
  if (!dialogOpen) {
    if (selected !== undefined || startQuest !== undefined) close = clearSelection;
    else if (!desktop && filtersOpen) close = () => setFiltersOpen(false);
    else if (search.sel !== undefined) close = clearSelection;
  }

  const screen = (
    <div
      className={`${MAP_SCREEN} flex flex-col gap-2.5 max-lg:pt-2.5 lg:block lg:[--spacing-w3-left-clearance:calc(--spacing(16)+var(--spacing-w3-legend-wide)+var(--spacing-w3-edge-gutter))] lg:has-[[data-overview-viewport]]:[--spacing-w3-journal-bottom:--spacing(79)] 2xl:[--spacing-w3-legend-wide:--spacing(128)]`}
    >
      <Button
        className={`${TEXT_BUTTON} sr-only focus:not-sr-only focus:fixed focus:top-2.5 focus:left-2.5 focus:z-50`}
        onClick={() => map?.getTargetElement()?.focus()}
      >
        {t("region.skipToMap")}
      </Button>
      <span role="status" className="sr-only">
        {pinStatus}
      </span>
      <MapShortcuts
        handlers={{
          search: dialogOpen ? undefined : focusSearch,
          searchPalette: dialogOpen ? undefined : focusSearch,
          close,
          // The desktop legend has its own toggle; F stays a phone key, so the hint bar keeps its room.
          filters: dialogOpen || desktop ? undefined : toggleFilters,
          zoomIn: dialogOpen ? undefined : () => zoomFromKeys(1),
          zoomOut: dialogOpen ? undefined : () => zoomFromKeys(-1),
          nextPin: dialogOpen || !mapFocused ? undefined : () => stepPin(1),
          previousPin: dialogOpen || !mapFocused ? undefined : () => stepPin(-1),
          floorDown: dialogOpen ? undefined : indoor.floorDown,
          floorUp: dialogOpen ? undefined : indoor.floorUp,
          help: dialogOpen ? undefined : showHelp,
          quests: dialogOpen || quests === undefined ? undefined : toggleQuests,
          markFound:
            dialogOpen ||
            shortcutKey === undefined ||
            !storage.writable ||
            Object.hasOwn(storage.unreadable, shortcutKey)
              ? undefined
              : () => void editProgress?.((current) => toggleFound(current, shortcutKey)),
        }}
      />
      <div className={STAGE}>
        <ProgressNotice
          className={`${PART} bg-w3-panel-solid py-1 text-center lg:top-2 lg:left-1/2 lg:max-w-w3-legend-wide lg:-translate-x-1/2 lg:px-2`}
        />
        <div
          data-label-cover=""
          className={`${PART} flex min-w-0 items-start gap-1 lg:top-2.5 lg:left-15 lg:max-w-w3-legend-wide`}
        >
          <WorldViewLink />
          <RegionSwitcher
            current={id}
            name={name}
            regions={successOf(entry)?.regions ?? []}
            strings={strings}
          />
        </div>
        <div
          data-map-cover="left"
          className={`${PART} z-11 lg:top-17 lg:left-15 lg:w-(--spacing-w3-legend-wide) lg:[--search-results-max-height:var(--spacing-w3-search-results)] lg:**:data-[slot=autocomplete-content]:bg-w3-screen`}
        >
          <SearchBox
            wide={desktop}
            ref={searchField}
            keyShortcuts={ariaKeys(["search", "searchPalette"])}
            entries={catalogSearch}
            onChoose={(entry) => {
              if (entry.kind === "quest") {
                const chosen = Schema.decodeOption(QuestId)(entry.id);
                if (Option.isSome(chosen)) openQuest(chosen.value);
                return;
              }
              if (entry.kind === "herb") {
                const point = catalog.selectHerb(entry.id);
                if (point !== undefined) {
                  const { floorId, ...place } = point;
                  if (floorId === undefined) selectPin(place);
                  else indoor.goInside(floorId, place.id);
                }
                return;
              }
              const feature =
                pinById(entry.id) ??
                pinById(pairedMerchantOf(gwent, catalog.merchants, filters, featureId(entry.id)));
              // An entrance or an indoor place goes inside, as a press on its pin does.
              const inner =
                feature === undefined ? undefined : (floors.get(feature.id) ?? feature.floorId);
              if (feature !== undefined && inner !== undefined) indoor.goInside(inner, feature.id);
              else if (feature !== undefined) selectPin(feature);
              else {
                const id = catalog.searchMerchants.find((merchant) => merchant.id === entry.id)?.id;
                if (id !== undefined) setSearch({ sel: featureId(id) });
              }
            }}
          />
        </div>
        <Collapsible
          ref={journalBox}
          data-map-cover={questsOpen ? "right" : undefined}
          open={questsOpen}
          onOpenChange={setQuestsOpen}
          className={`${PART} ${JOURNAL_WIDTH} flex min-w-0 flex-col gap-2.5 lg:pointer-events-none lg:top-2.5 lg:right-w3-journal-right lg:bottom-(--spacing-w3-journal-bottom) lg:items-end ${tracking ? "lg:grid lg:w-166.5 lg:grid-cols-[1fr_auto] lg:grid-rows-[var(--spacing-w3-tracker-title)_minmax(0,1fr)] lg:gap-x-2.5" : ""} ${journalClearance ? "lg:max-[1914px]:bottom-[max(var(--spacing-w3-journal-bottom),calc(var(--spacing-w3-card-bottom)+var(--w3-quest-card-height)+var(--spacing-w3-edge-gutter)))]" : ""}`}
        >
          {/* A ref that changes on opening runs once per opening, after the panel is laid out. */}
          <div
            ref={questsOpen ? revealParentOnPhone : undefined}
            data-label-cover=""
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
                progressShortcut={
                  shortcutKey === selectedKey || shortcutKey === startKey
                    ? undefined
                    : progressShortcut
                }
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
          open={desktop ? legendOpen : filtersOpen}
          onOpenChange={desktop ? setLegendOpen : setFiltersOpen}
          className="contents"
        >
          <div data-map-cover="left" className={`${PART} lg:top-32 lg:left-15`}>
            <CollapsibleTrigger
              render={
                <button
                  type="button"
                  className={cn(buttonVariants({ className: `${TEXT_BUTTON} gap-2.5` }))}
                />
              }
              aria-keyshortcuts={desktop ? undefined : ariaKeys(["filters"])}
            >
              {t("filters.heading")}
              <ChevronDownIcon
                aria-hidden="true"
                className="size-4 shrink-0 transition-transform ease-out in-aria-expanded:rotate-180"
              />
            </CollapsibleTrigger>
          </div>
          <CollapsiblePanel
            keepMounted
            render={<section aria-label={t("filters.heading")} data-map-cover="left" />}
            className={`${PART} lg:top-46.5 lg:left-15`}
          >
            <div
              ref={filtersOpen ? revealOnPhone : undefined}
              className={`${PANEL_SOLID} relative mx-auto max-h-72 w-full max-w-w3-legend overflow-hidden phone-map:max-h-w3-phone-panel lg:max-h-w3-legend-desktop lg:w-(--spacing-w3-legend-wide) lg:max-w-none`}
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
                  start={startQuest?.id ?? search.quest}
                  starts={[...drawnStarts.values()]}
                  centre={() => map?.getView().getCenter() ?? [camera?.x ?? 0, camera?.y ?? 0]}
                  jump={jumpToPin}
                  jumpStart={(stop) => {
                    selectStart(stop.id);
                    if (map !== undefined) showOpen(map, stop.position, PIN_ZOOM);
                  }}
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
            <IndoorMaps
              index={index}
              baseUrl={region.baseUrl}
              selectedFloor={selected?.floorId ?? selectedFloor}
              placeName={(plan) => {
                const place = nearestPlace(plan, namedPlaces);
                return place === undefined ? undefined : featureLabel(place, strings, legend);
              }}
            />
          )}
          {features === undefined ? null : (
            <FeatureLayer
              features={mapPins}
              filters={filters}
              selected={mapSelection(search.sel, mapPins, gwent)}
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
              filters={ownSwitchFilters(filters.hiddenExpansions)}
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
            <ObjectiveLayer markers={drawnMarkers} chosen={startQuest?.id} />
          )}
          <MapInteractions
            floorOf={(feature) => floors.get(feature)}
            onSelect={(id) => {
              const feature = pinById(id);
              if (feature === undefined)
                setSearch(
                  { sel: id },
                  { replace: id === search.sel, state: { focusedObjective: undefined } },
                );
              else selectPin(feature, false);
            }}
            onSelectStart={selectStart}
            onGoInside={indoor.goInside}
            onEnter={() => {
              if (selectedFloor !== undefined) indoor.goInside(selectedFloor);
            }}
          />
          {/* Below the desktop layout the card sits in the page, not over the map. */}
          <RegionOverview
            region={region}
            card={desktop ? cardBox : null}
            zoomKeys={{ in: ariaKeys(["zoomIn"]), out: ariaKeys(["zoomOut"]) }}
          />
        </AtlasMap>
      </div>
      <div className={STAGE}>
        <div aria-hidden="true" className="absolute inset-0 w3-vignette max-lg:hidden" />
        {dialogOpen ? null : (
          <ShortcutHintBar hints={questTarget ? { markFound: t("progress.markDone") } : {}} />
        )}
        <div
          data-label-cover=""
          className={`${PART} flex flex-col items-start gap-1 lg:bottom-17 lg:left-15`}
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
                        className: `${TEXT_BUTTON} min-h-10.5 w-34 max-w-full dark:bg-w3-panel`,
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
          <div className="flex flex-wrap gap-1">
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
            data-map-cover="bottom"
            className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-h-[calc(100dvh-var(--spacing-w3-card-bottom)-var(--spacing-w3-edge-gutter))] lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))] lg:overflow-y-auto lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
          >
            <OpenQuest value={questOpener}>
              <FeatureCard
                ref={revealCardOnPhone}
                title={selectedLabel}
                level={
                  selectedAt === undefined
                    ? undefined
                    : levelWords(t, selectedAt, i18n.resolvedLanguage)
                }
                levelNote={selectedAt?.unpictured === true ? t("interior.unpictured") : undefined}
                feature={selected === undefined ? undefined : { pin: selected, region: id }}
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
                      {vendor === undefined ? null : (
                        <MerchantDetails
                          merchant={vendor}
                          phaseNumber={catalog.vendor?.index ?? 0}
                          kind={merchantKindName(vendor.pinType, catalog.merchants, strings)}
                          merchants={catalog.merchants}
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
                onGoInside={
                  selectedFloor === undefined || inside
                    ? undefined
                    : () => indoor.goInside(selectedFloor)
                }
                onClose={clearSelection}
              />
            </OpenQuest>
          </div>
        )}
        {startQuest === undefined || quests === undefined ? null : (
          <div
            key={startQuest.id}
            ref={setCardBox}
            data-map-cover="bottom"
            className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))] lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
          >
            <QuestStartCard
              ref={revealCardOnPhone}
              quest={startQuest}
              index={quests}
              strings={strings}
              progressShortcut={shortcutKey === startKey ? progressShortcut : undefined}
              onOpen={() => openQuest(startQuest.id)}
              onClose={clearSelection}
            />
          </div>
        )}
      </div>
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
