import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Collapsible, CollapsiblePanel, CollapsibleTrigger } from "@ui-sdk/react/collapsible";
import type { SnapPoint } from "@ui-sdk/react/drawer";
import { cn } from "cn";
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
  searchAtom,
  useOptionalDataAtom,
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
import { cardTitle, namedPlaces, nearestPlace } from "../data/card-title.ts";
import { featureLabel, pinTypeLabel, plainGameText, regionName, textOf } from "../data/names.ts";
import {
  CONTAINER_PIN,
  containerDetailsTitle,
  containerTitle,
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
  type GwentCardId,
  type FloorId,
  type InteriorIndex,
  type ObjectiveId,
  type Quest,
  type RegionId,
} from "../data/schema.ts";
import { IndoorMaps } from "../interiors/IndoorMaps.tsx";
import { InteriorsToggle } from "../interiors/InteriorsToggle.tsx";
import { shownLevelsAtom } from "../interiors/indoor-state.ts";
import { levelWords } from "../interiors/level-words.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION } from "../interiors/overlay.ts";
import {
  findPlan,
  nearestPlace as nearestPlanPlace,
  indoorAt,
  isBuilding,
  nearestLevel,
  settlementCaves,
  type Plan,
} from "../interiors/plans.ts";
import { openPlace, showInOpen } from "../interiors/go-inside.ts";
import { useIndoorFloor } from "../interiors/useIndoorFloor.ts";
import { coveredBoxes, fitOpen, levelAtLeast, showOpen } from "../interiors/go-inside.ts";
import { entranceFloors } from "../interiors/model.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { PIN_ZOOM } from "../map/camera.ts";
import { isFastTravel } from "../map/features.ts";
import { pinsInExtent } from "../map/selection.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { countFeatures, isVisible, ownSwitchFilters } from "../map/filters.ts";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { zoomBy } from "../map/motion.ts";
import { usePinArt } from "../map/pin-art.ts";
import { RegionOverview } from "../map/RegionOverview.tsx";
import {
  mapMarkers,
  markersOnLevels,
  objectiveRows,
  questPoints,
  type Focus,
} from "../quests/model.ts";
import { fitQuest, QUEST_CLOSEST_RESOLUTION } from "../quests/quest-camera.ts";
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
  type Filters,
  gwentPanelAtom,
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
  setFound,
} from "../state/progress-model.ts";
import { editProgressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import { cameraOf, parseRegionSearch, useRegionParam, useRegionSearch } from "../state/url.ts";
import { PANEL, PANEL_SOLID, TEXT_BUTTON } from "../ui/classes.ts";
import { ExpanderArrow } from "../ui/ExpanderArrow.tsx";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { ContainerContents, MerchantDetails } from "../ui/CatalogDetails.tsx";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { CardSourceLayer } from "../gwent/CardSourceLayer.tsx";
import { chosenPlaces, pinsWithout, placesHere, sourcePins } from "../gwent/card-map.ts";
import { cardName, placeOf } from "../gwent/checklist.ts";
import { ChosenCardNote } from "../gwent/ChosenCardNote.tsx";
import { GwentChecklist } from "../gwent/GwentChecklist.tsx";
import { OpenQuest } from "../quests/open-quest.ts";
import { mapSelection, withoutPairedPlayers } from "../gwent/pairing.ts";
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
import { Attribution } from "../ui/Attribution.tsx";
import { useLayout } from "../ui/layout.ts";
import { HALF, MapTopRow, PanelSheet, PanelTabs, PEEK, type PanelTab } from "../ui/MapPanels.tsx";

// The map fills the window at every width; from 64 rem its panels float over it, and below it
// they sit in a side panel or a bottom sheet (docs/ui.md section 9.4).
const MAP_SCREEN = "fixed inset-0";
const MAP_BOX = "absolute inset-0 overflow-hidden side:left-w3-side-panel";
const STAGE = "pointer-events-none absolute inset-0 overflow-hidden";
const PART = "pointer-events-auto z-10 lg:absolute";
const STATE = `${MAP_SCREEN} flex items-center justify-center p-2.5`;
const EMPTY_PINS: ReadonlyArray<Feature> = [];
const NOTABLE_ROW = [CONTAINER_PIN];
const NO_ROWS: ReadonlyArray<string> = [];
const NO_EXPANSIONS: Filters["hiddenExpansions"] = [];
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
// After React has laid out the panels the change opens, so the open part of the map is measured.
const afterLayout = (run: () => void) => requestAnimationFrame(() => requestAnimationFrame(run));

// Shared with the card to clear the legend's focus outline (docs/ui.md §6.8).
const JOURNAL_WIDTH =
  "lg:max-w-[calc(100%-var(--spacing-w3-left-clearance)-var(--spacing-w3-journal-right))]";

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
  const objectiveDone = (objective: ObjectiveId) =>
    found(progress, objectiveProgressKey(objective));
  const editProgress = useAtomValue(editProgressAtom);
  const indoorMaps = useAtomValue(interiorsOnMapAtom);
  const [placeNames, setPlaceNames] = useAtom(placeNamesAtom);
  const shownLevels = useAtomValue(shownLevelsAtom);
  const spoilers = useAtomValue(spoilersAtom);
  const [lastView, setLastView] = useAtom(lastViewAtom(id));
  const [map, setMap] = useState<OlMap>();
  // The region the map was made for: one render can still hold the last region's map.
  const mapRegion = useRef<RegionId>(undefined);
  const searchField = useRef<HTMLInputElement>(null);
  const ariaKeys = useShortcutAria();
  const [helpOpen, setHelpOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState(false);
  const [helpReturnFocus, setHelpReturnFocus] = useState<HTMLElement>();
  const layout = useLayout();
  const desktop = layout === "desktop";
  const mapFocused = useSyncExternalStore(
    subscribeFocus,
    () => map !== undefined && document.activeElement === map.getTargetElement(),
  );
  const [pinStatus, setPinStatus] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  // Below 64 rem: the tab chosen last besides the card, whether the card is in front, and how far
  // the sheet is raised (docs/ui.md section 9.4).
  const [panelTab, setPanelTab] = useState<"quests" | "filters" | "gwent">("filters");
  const [cardFront, setCardFront] = useState(true);
  const [snap, setSnap] = useState<SnapPoint>(PEEK);
  const [lowerOnClose, setLowerOnClose] = useState(false);
  const [shownCard, setShownCard] = useState<string>();
  const [questsOpen, setQuestsOpen] = useAtom(questJournalAtom);
  const [legendOpen, setLegendOpen] = useAtom(legendOpenAtom);
  const [gwentOpen, setGwentOpen] = useAtom(gwentPanelAtom);
  const journalBox = useRef<HTMLDivElement>(null);
  const journalPanel = useRef<HTMLDivElement>(null);
  const [cardBox, setCardBox] = useState<HTMLDivElement | null>(null);
  const { search, setSearch, historyState } = useRegionSearch();
  const navigate = useNavigate();
  const { labels } = useAtomValue(regionNamesAtom(id));
  const strings = successOf(stringsResult);
  const region = successOf(result);
  const features = successOf(featuresResult)?.features;
  const selected = features?.find((feature) => feature.id === search.sel);
  const indoor = useIndoorFloor({ index, map });
  const catalog = useCatalog(id, search.sel, strings);
  const vendor = catalog.vendor?.merchant;
  const gwentResult = useDataAtom(gwentAtom);
  const gwent = successOf(gwentResult);
  const plant = catalog.herb;
  const containerFloorRow = catalog.containerFloorRow;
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
              ? containerFloorRow === undefined
                ? search.sel
                : containerTitle(containerFloorRow.kind, containerFloorRow.nameStringId, strings)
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
  const vendorAt =
    catalog.vendor === undefined ? undefined : merchantPosition(catalog.vendor.phase.location);
  const title =
    selectedLabel === undefined
      ? undefined
      : cardTitle({
          label: selectedLabel,
          pinType: selected?.pinType,
          kind: selected?.pinType === "GwentPlayer" ? t("gwent.player") : typeName,
          name: textOf(strings, nameStringId),
          nameStringId,
          shared: legend?.sharedNameStringIds,
          place: nearestPlace(
            namedPlaces(features ?? EMPTY_PINS, strings, legend),
            selected?.position ??
              vendorAt ??
              plant?.position ??
              catalog.container?.container.position ??
              containerFloorRow?.position,
          ),
        });
  const mapPins = withCatalogPins(
    withoutPairedPlayers(features ?? EMPTY_PINS, gwent, catalog.merchants, filters),
  )(catalog.pins);
  // The Gwent card chosen in its panel: its places here get rings and pins that stay drawn, in
  // place of the region's own copies (docs/ui.md §6.21).
  const hasGwent = successOf(entry)?.gwent !== undefined;
  const searchResult = useOptionalDataAtom(search.card !== undefined, searchAtom);
  const chosenCard = gwent?.cards.find((card) => card.id === search.card);
  const cardPlaces = chosenPlaces(chosenCard, successOf(searchResult));
  const cardHere = placesHere(cardPlaces, gwent, id);
  const layerPins = pinsWithout(mapPins, cardHere.ids);
  const cardPins = sourcePins(cardHere, mapPins);
  const chosenPlace = placeOf(cardHere.places, search.sel, gwent);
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
  // The open quest's own start shows no second card: the journal already holds it.
  const startQuest =
    selectedLabel === undefined && search.start !== search.quest
      ? quests?.quests.find(({ id }) => id === search.start)
      : undefined;
  // A new card comes to the front and raises a resting sheet, which its closing lowers again.
  const cardKey = selectedLabel !== undefined ? (vendor?.id ?? search.sel) : startQuest?.id;
  if (cardKey !== shownCard) {
    setShownCard(cardKey);
    if (cardKey !== undefined) {
      setCardFront(true);
      if (snap === PEEK) {
        setSnap(HALF);
        setLowerOnClose(true);
      }
    } else if (lowerOnClose) {
      setSnap(PEEK);
      setLowerOnClose(false);
    }
  }
  const shownTab: PanelTab = cardKey !== undefined && cardFront ? "card" : panelTab;
  const raised = layout === "side" || snap !== PEEK;
  const journalShown = desktop ? questsOpen : shownTab === "quests" && raised;
  // Once the user moves the sheet, closing the card leaves it where they put it.
  const moveSheet = (next: SnapPoint) => {
    setSnap(next);
    setLowerOnClose(false);
  };
  const showPanel = (tab: "quests" | "filters" | "gwent") => {
    setCardFront(false);
    setPanelTab(tab);
    moveSheet(snap === PEEK ? HALF : snap);
  };
  const showJournal = () => {
    if (desktop) setQuestsOpen(true);
    else showPanel("quests");
  };
  // A second press lowers the sheet; beside the map, where nothing lowers, it shows the other tab.
  const togglePanel = (tab: "quests" | "filters") => {
    if (shownTab !== tab || !raised) showPanel(tab);
    else if (layout === "sheet") moveSheet(PEEK);
    else showPanel(tab === "quests" ? "filters" : "quests");
  };
  const selectStart = (start: QuestId) => {
    if (start !== search.quest) {
      setSearch(
        { start },
        { replace: start === search.start, state: { focusedObjective: undefined } },
      );
      return;
    }
    setSearch({ sel: undefined, start: undefined }, { replace: true });
    showJournal();
    // After the journal has opened and laid out its detail.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        journalPanel.current?.querySelector<HTMLElement>("[data-quest-title]")?.focus(),
      ),
    );
  };
  // A page that opens on a quest with no camera, as a quest chosen in another region's journal
  // does, fits it once. Read on arrival: the map writes its first camera before the quests load.
  const arrivalOf = () => ({
    region: id,
    quest: cameraOf(search) === undefined ? search.quest : undefined,
  });
  const [arrival, setArrival] = useState(arrivalOf);
  if (arrival.region !== id) setArrival(arrivalOf());
  const fitted = useRef<typeof arrival>(undefined);
  useEffect(() => {
    if (fitted.current === arrival || map === undefined || mapRegion.current !== arrival.region)
      return;
    if (quests?.region !== arrival.region) return;
    const chosen = quests.quests.find((each) => each.id === arrival.quest);
    if (chosen === undefined) return;
    fitted.current = arrival;
    const points = questPoints(
      chosen,
      spoilers.includes(chosen.id),
      index?.interiors ?? [],
      (objective) => found(progress, objectiveProgressKey(objective)),
    );
    requestAnimationFrame(() => requestAnimationFrame(() => fitQuest(map, points)));
  }, [arrival, map, quests, spoilers, index, progress]);
  const journalClearance =
    desktop && questsOpen && (selectedLabel !== undefined || startQuest !== undefined);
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

  // The selected place stays in the map's open part (docs/ui.md section 9.5). A link puts it there
  // unless it names a floor, whose fly places the view; a new selection, when a card covers it; a
  // panel change, only when it covers a place that lay open, never one the user panned away.
  const kept = pinById(search.sel)?.position;
  const keptX = kept?.x;
  const keptY = kept?.y;
  const panelKey = [layout, questsOpen, legendOpen, gwentOpen, snap, shownTab].join(" ");
  const keptCause = `${search.sel} ${panelKey}`;
  // What sizes the panels over the map, for the plan in focus: the data that fills them included.
  const panelState = [panelKey, cardKey, quests, features, strings]
    .map((part) => (typeof part === "string" ? part : part === undefined ? "-" : "+"))
    .join(" ");
  const keptSeen = useRef<{ readonly cause: string; readonly sel: string | undefined }>(undefined);
  const keptOpen = useRef(false);
  const floorLink = search.floor !== undefined;
  useEffect(() => {
    if (map === undefined || keptX === undefined || keptY === undefined) return;
    const track = () => {
      keptOpen.current = openPlace(map, [keptX, keptY]) === "open";
    };
    map.on("moveend", track);
    return () => map.un("moveend", track);
  }, [map, keptX, keptY]);
  useEffect(() => {
    if (map === undefined || keptX === undefined || keptY === undefined) return;
    const seen = keptSeen.current;
    if (seen?.cause === keptCause) return;
    keptSeen.current = { cause: keptCause, sel: search.sel };
    if (seen === undefined && floorLink) return;
    afterLayout(() => {
      // A move under way, such as Go inside or a choice's own centring, already puts the place.
      if (map.getView().getAnimating()) return;
      const place = openPlace(map, [keptX, keptY]);
      const move =
        seen === undefined
          ? place !== "open"
          : seen.sel !== search.sel
            ? place === "covered"
            : place === "covered" && keptOpen.current;
      if (move) showInOpen(map, [keptX, keptY]);
      else keptOpen.current = place === "open";
    });
  }, [map, keptX, keptY, keptCause, floorLink, search.sel]);

  // Choosing a card, or a page that opens on one with no camera, fits its places here once.
  const cardArrival = () => ({
    region: id,
    card: cameraOf(search) === undefined ? search.card : undefined,
  });
  const [cardFit, setCardFit] = useState(cardArrival);
  if (cardFit.region !== id) setCardFit(cardArrival());
  const cardFitted = useRef<typeof cardFit>(undefined);
  const fitCard = (ready: OlMap, points: ReadonlyArray<readonly [number, number]>) => {
    const extent = boundingExtent(points.map(([x, y]) => [x, y]));
    afterLayout(() =>
      fitOpen(ready, extent, (fit) => levelAtLeast(ready, Math.max(fit, PIN_ZOOM))),
    );
  };
  useEffect(() => {
    if (map === undefined || mapRegion.current !== cardFit.region) return;
    if (cardFitted.current === cardFit || cardFit.card === undefined) return;
    if (cardFit.card !== search.card || cardPlaces === undefined) return;
    cardFitted.current = cardFit;
    if (cardHere.points.length > 0) fitCard(map, cardHere.points);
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
  const revealed = quest !== undefined && spoilers.includes(quest.id);
  // A journal line can stand for several objectives of one text; they are marked together.
  const focusedRow =
    quest === undefined || historyState?.focusedObjective === undefined
      ? undefined
      : objectiveRows(quest, revealed, strings, objectiveDone).find((row) =>
          row.ids.some((id) => id === historyState.focusedObjective),
        );
  const focusedObjective = quest?.objectives.find(({ id }) => id === focusedRow?.id);
  const startKey = startQuest === undefined ? undefined : questProgressKey(startQuest.id);
  const shortcutKey =
    focusedObjective !== undefined
      ? objectiveProgressKey(focusedObjective.id)
      : (selectedKey ?? startKey ?? (quest === undefined ? undefined : questProgressKey(quest.id)));
  const progressShortcut = ariaKeys(["markFound"]);
  // Quests and objectives are done, not found (docs/ui.md §6.18).
  const questTarget =
    focusedObjective !== undefined || (selectedKey === undefined && shortcutKey !== undefined);
  const shortcutKeys =
    focusedRow === undefined || shortcutKey === undefined
      ? [shortcutKey]
      : focusedRow.ids.map(objectiveProgressKey);
  const tracking = !journalShown && quest !== undefined;
  const drawnMarkers =
    quests === undefined
      ? []
      : markersOnLevels(
          mapMarkers(
            quests.quests,
            search.quest,
            spoilers,
            filters.hiddenQuestTypes ?? [],
            objectiveDone,
          ),
          (floor) => indoorAt(index, floor),
          shownLevels,
          search.quest,
        ).flatMap((marker) => {
          const key =
            marker.source === "start"
              ? questProgressKey(marker.quest)
              : objectiveProgressKey(marker.source);
          const marked = found(progress, key);
          return marked &&
            filters.hideFound === true &&
            !(focusedRow?.ids.some((id) => id === marker.source) ?? false)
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
  // The legend's summary counts everything drawn: pins, catalogue layers and quest marks.
  const shownPin = (pin: Feature, pinFilters: Filters) =>
    isVisible(pin, pinFilters) &&
    !(filters.hideFound === true && found(progress, featureKey(pin.id)));
  const drawn = {
    visible:
      mapPins.filter((pin) => shownPin(pin, filters)).length +
      catalog.herbPins.length +
      catalog.extraContainers.filter((pin) =>
        shownPin(pin, ownSwitchFilters(filters.hiddenExpansions)),
      ).length +
      drawnMarkers.length,
    total:
      mapPins.length +
      catalog.herbPins.length +
      catalog.extraContainers.length +
      (quests === undefined ? 0 : mapMarkers(quests.quests, search.quest, spoilers, []).length),
  };
  const questLoadFailed = isSettledFailure(questsResult);
  const interiors = index?.interiors ?? [];
  // docs/ui.md §6.13, Quest camera: an opened quest is fitted into the open map once the journal
  // has laid out, as it changes what the map has free.
  const fitToQuest = (id: QuestId) => {
    const chosen = quests?.quests.find((each) => each.id === id);
    if (chosen === undefined || map === undefined) return;
    const points = questPoints(chosen, spoilers.includes(id), interiors, objectiveDone);
    requestAnimationFrame(() => requestAnimationFrame(() => fitQuest(map, points)));
  };
  const selectQuest = (quest: QuestId | undefined, region?: RegionId) => {
    if (region !== undefined && region !== id) {
      void navigate({ to: "/$region", params: { region }, search: parseRegionSearch({ quest }) });
      return;
    }
    setSearch(
      { quest, sel: undefined, start: undefined, floor: undefined },
      { state: { focusedObjective: undefined } },
    );
    if (quest !== undefined) fitToQuest(quest);
  };
  const closeQuest = () => {
    if (journalPanel.current?.contains(document.activeElement)) {
      journalBox.current
        ?.querySelector<HTMLElement>('[data-slot="collapsible-trigger"]')
        ?.focus({ preventScroll: true });
    }
    selectQuest(undefined);
  };
  // Quest references open the quest in the journal.
  const openQuest = (id: QuestId) => {
    selectQuest(id);
    showJournal();
  };
  const questOpener = (id: QuestId) =>
    quests?.quests.some((each) => each.id === id) === true ? () => openQuest(id) : undefined;
  // Choosing an objective zooms in to it, never out (docs/ui.md §6.13, Quest camera). Like a chosen
  // place, it comes to the map's open part once its card is laid out.
  const focusObjective = ({ x, y, sel }: Focus, focusedObjective?: ObjectiveId) => {
    const res = camera?.res ?? map?.getView().getResolution();
    setSearch(
      {
        x,
        y,
        res: res === undefined ? undefined : Math.min(res, QUEST_CLOSEST_RESOLUTION),
        sel,
        floor: undefined,
      },
      { state: { focusedObjective } },
    );
    if (map !== undefined) afterLayout(() => showInOpen(map, [x, y]));
  };
  const floors = index === undefined ? new Map<FeatureId, FloorId>() : entranceFloors(index);
  // A plan takes the name of the signpost or harbour nearest it (docs/ui.md section 6.17).
  const planPlaces = (features ?? EMPTY_PINS).filter(
    (feature) => isFastTravel(feature.pinType) && feature.nameStringId !== undefined,
  );
  const planPlaceName = (plan: Plan): string | undefined => {
    const place = nearestPlanPlace(plan, planPlaces);
    return place === undefined ? undefined : featureLabel(place, strings, legend);
  };
  const containerFloor = catalog.container?.container.floor;
  const selectedFloor =
    (selected === undefined ? undefined : (floors.get(selected.id) ?? selected.floorId)) ??
    plant?.floorId ??
    catalog.vendor?.phase.interior?.floorId ??
    (containerFloor === undefined
      ? containerFloorRow?.floorId
      : catalog.container?.file.floors[containerFloor]?.floor);
  // An indoor place's floor in words; an entrance stands outdoors and has none.
  const selectedAt =
    selectedFloor === undefined || (selected !== undefined && floors.has(selected.id))
      ? undefined
      : indoorAt(index, selectedFloor);
  const selectedPlan =
    index === undefined || selectedFloor === undefined ? undefined : findPlan(index, selectedFloor);
  const selectedLevel =
    selectedAt === undefined ? undefined : levelWords(t, selectedAt, i18n.resolvedLanguage);
  const containerPlanPlace =
    !catalog.wantsContainer || selectedPlan === undefined ? undefined : planPlaceName(selectedPlan);
  const chosenPlan =
    index === undefined || search.floor === undefined ? undefined : findPlan(index, search.floor);
  // What an entrance leads into, and the places the game marks inside (docs/ui.md §6.8).
  const entrance =
    selected === undefined || !floors.has(selected.id) || selectedPlan === undefined
      ? undefined
      : {
          building: isBuilding(selectedPlan),
          inside: [
            ...new Set(
              (features ?? EMPTY_PINS).flatMap((pin) =>
                pin.floorId !== undefined &&
                pin.pinType !== selected.pinType &&
                index !== undefined &&
                findPlan(index, pin.floorId)?.id === selectedPlan.id
                  ? [featureLabel(pin, strings, legend)]
                  : [],
              ),
            ),
          ],
        };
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
    if (move && map !== undefined) {
      const { x, y } = feature.position;
      afterLayout(() => showInOpen(map, [x, y]));
    }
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
      if (map !== undefined) afterLayout(() => showOpen(map, feature.position, limit ?? PIN_ZOOM));
    } else if (
      indoorMaps &&
      limit !== undefined &&
      (map === undefined || map.getView().getMinResolution() <= limit)
    ) {
      selectPin({ ...feature, floorId: floor }, false);
      if (map !== undefined) afterLayout(() => showOpen(map, feature.position, limit));
    } else {
      indoor.goInside(floor, feature.id);
    }
  };
  // The focused map zooms with its own keys.
  const zoomFromKeys = (delta: 1 | -1) => {
    if (map !== undefined && document.activeElement !== map.getTargetElement())
      zoomBy(map.getView(), delta);
  };
  const focusSearch = () => {
    if (desktop || searchOpen) searchField.current?.focus();
    else {
      setSearchOpen(true);
      requestAnimationFrame(() => searchField.current?.focus());
    }
  };
  const toggleQuests = () => {
    if (!desktop) {
      togglePanel("quests");
      return;
    }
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
    const next =
      at === -1
        ? direction === 1
          ? 0
          : pins.length - 1
        : (at + direction + pins.length) % pins.length;
    const pin = pins[next];
    if (pin === undefined) return;
    selectPin(pin, false);
    const name = featureLabel(pin, strings, legend);
    const atFloor = indoorAt(index, pin.floorId);
    setPinStatus(
      t("map.pinStatus", {
        name:
          atFloor === undefined
            ? name
            : t("map.pinWithLevel", { name, level: levelWords(t, atFloor, i18n.resolvedLanguage) }),
        current: formatNumber(next + 1, i18n.language),
        total: formatNumber(pins.length, i18n.language),
      }),
    );
  };
  const dialogOpen = helpOpen || progressOpen;
  let close: (() => void) | undefined;
  if (!dialogOpen) {
    if (selected !== undefined || startQuest !== undefined) close = clearSelection;
    else if (layout === "sheet" && snap !== PEEK) close = () => moveSheet(PEEK);
    else if (search.sel !== undefined) close = clearSelection;
    else if (search.quest !== undefined) close = closeQuest;
  }

  const chooseCard = (card: GwentCardId | undefined) => {
    setSearch({ card });
    if (card !== undefined) setCardFit({ region: id, card });
  };
  const listedRegions = successOf(entry)?.regions ?? [];
  const checklist = (
    <GwentChecklist
      gwent={gwent}
      failed={isSettledFailure(gwentResult)}
      strings={strings}
      chosen={search.card}
      places={cardPlaces}
      region={id}
      regions={listedRegions.map((each) => each.id)}
      regionName={(other) => {
        const listedRegion = listedRegions.find((each) => each.id === other);
        return listedRegion === undefined ? other : regionName(listedRegion, strings);
      }}
      onChoose={chooseCard}
      onShowHere={() => {
        if (map !== undefined && cardHere.points.length > 0) fitCard(map, cardHere.points);
      }}
      onJump={(other) =>
        void navigate({
          to: "/$region",
          params: { region: other },
          search: parseRegionSearch({ card: search.card }),
        })
      }
      onQuest={(quest, other) => (other === id ? openQuest(quest) : selectQuest(quest, other))}
    />
  );
  const searchBox = (
    <SearchBox
      region={id}
      centre={() => {
        const [x, y] = map?.getView().getCenter() ?? [];
        return x === undefined || y === undefined ? undefined : { x, y };
      }}
      ref={searchField}
      keyShortcuts={ariaKeys(["search", "searchPalette"])}
      onChosen={() => {
        if (!desktop) setSearchOpen(false);
      }}
      onChoose={(target) => {
        if (target.kind === "quest") {
          openQuest(target.quest.id);
          return;
        }
        if (target.kind === "region") return;
        const { spot } = target;
        if (spot._tag === "Herb") {
          const point = catalog.selectHerb(`herb:${spot.item}`);
          if (point !== undefined) {
            const { floorId, ...place } = point;
            if (floorId === undefined) selectPin(place);
            else indoor.goInside(floorId, place.id);
          }
          return;
        }
        const feature = pinById(spot.sel);
        // An entrance or an indoor place goes inside, as a press on its pin does.
        const inner =
          feature === undefined ? undefined : (floors.get(feature.id) ?? feature.floorId);
        if (feature !== undefined && inner !== undefined) indoor.goInside(inner, feature.id);
        else if (feature !== undefined) selectPin(feature);
        else setSearch({ sel: spot.sel });
      }}
    />
  );
  const journal =
    quests === undefined ? null : (
      <QuestPanel
        quests={quests}
        strings={strings}
        interiors={interiors}
        selected={search.quest}
        onSelect={selectQuest}
        onFocus={focusObjective}
        progressShortcut={
          shortcutKey === selectedKey || shortcutKey === startKey ? undefined : progressShortcut
        }
        focusedObjective={focusedObjective?.id}
      />
    );
  const tracker = tracking ? (
    <QuestTracker
      quest={quest}
      strings={strings}
      interiors={interiors}
      revealed={revealed}
      highlighted={historyState?.focusedObjective}
      onFocus={focusObjective}
      onShowAll={showJournal}
    />
  ) : null;
  const questFailure = questLoadFailed ? (
    <div className="pointer-events-auto">
      <MessagePanel>
        <p>
          {failureOf(questsResult)?._tag === "ManifestNotListedError"
            ? t("region.notFound")
            : t("region.loadFailed")}
        </p>
      </MessagePanel>
    </div>
  ) : null;
  const filterPanel = (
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
        if (map !== undefined) afterLayout(() => showOpen(map, stop.position, PIN_ZOOM));
      }}
    >
      <MapFilters
        legend={legend}
        strings={strings}
        counts={countFeatures(features ?? [], filters, (id) => found(progress, featureKey(id)))}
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
        onHideCatalog={catalog.hide}
        drawn={drawn}
      />
    </PinCycles>
  );
  const viewToggles = (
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
  );
  const helpButton = (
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
                  className: `${TEXT_BUTTON} min-h-10.5 w-34 max-w-full dark:bg-w3-panel pointer-coarse:hidden`,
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
  );
  const featureCard =
    selectedLabel === undefined ? null : (
      <OpenQuest value={questOpener}>
        <FeatureCard
          title={title ?? selectedLabel}
          level={
            selectedLevel === undefined || containerPlanPlace === undefined
              ? selectedLevel
              : t("interior.levelAtPlan", {
                  level: selectedLevel,
                  plan: t("interior.planNear", { place: containerPlanPlace }),
                })
          }
          levelNote={selectedAt?.unpictured === true ? t("interior.unpictured") : undefined}
          feature={selected === undefined ? undefined : { pin: selected, region: id }}
          entrance={entrance}
          onSelectPlace={(place) =>
            setSearch({ sel: place }, { replace: true, state: { focusedObjective: undefined } })
          }
          merchant={vendor === undefined ? undefined : { id: vendor.id, region: id }}
          guideTitle={guideTitle}
          progressKey={selectedKey}
          progressShortcut={shortcutKey === selectedKey ? progressShortcut : undefined}
          details={
            <>
              {chosenPlace === undefined || chosenCard === undefined ? null : (
                <ChosenCardNote place={chosenPlace} card={cardName(chosenCard, strings)} />
              )}
              {vendor === undefined && !catalog.wantsContainer && plant === undefined ? null : (
                <div data-details className="mt-4 grid gap-2 px-3.5 text-w3-body w3-type-counter">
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
              )}
            </>
          }
          onGoInside={
            selectedFloor === undefined || inside ? undefined : () => indoor.goInside(selectedFloor)
          }
          onClose={clearSelection}
        />
      </OpenQuest>
    );
  const startCard =
    startQuest === undefined || quests === undefined ? null : (
      <QuestStartCard
        quest={startQuest}
        index={quests}
        strings={strings}
        progressShortcut={shortcutKey === startKey ? progressShortcut : undefined}
        onOpen={() => openQuest(startQuest.id)}
        onClose={clearSelection}
      />
    );

  const desktopTop = (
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
        {searchBox}
      </div>
      <Collapsible
        ref={journalBox}
        data-map-cover={questsOpen ? "right" : undefined}
        open={questsOpen}
        onOpenChange={setQuestsOpen}
        className={`${PART} ${JOURNAL_WIDTH} flex min-w-0 flex-col gap-2.5 lg:pointer-events-none lg:top-2.5 lg:right-w3-journal-right lg:bottom-(--spacing-w3-journal-bottom) lg:items-end ${journalClearance ? "lg:max-[1914px]:bottom-[max(var(--spacing-w3-journal-bottom),calc(var(--spacing-w3-card-bottom)+var(--w3-quest-card-height)+var(--spacing-w3-edge-gutter)))]" : ""}`}
      >
        <div data-label-cover="" className="pointer-events-auto lg:z-1">
          <TrackerTitle title={t("quests.heading")} toggle={{ keys: ariaKeys(["quests"]) }} />
        </div>
        {/* The outgoing panel must leave the tracker grid while UI SDK finishes closing. */}
        {journal === null ? null : (
          <CollapsiblePanel ref={journalPanel} keepMounted className="contents data-closed:hidden">
            {journal}
          </CollapsiblePanel>
        )}
        {tracker}
        {questFailure}
      </Collapsible>
      {/* The legend and the Gwent cards share the left column, one at a time (docs/ui.md §6.21). */}
      <Collapsible
        open={legendOpen && !gwentOpen}
        onOpenChange={(open) => {
          setLegendOpen(open);
          if (open) setGwentOpen(false);
        }}
        className="contents"
      >
        <div data-map-cover="left" className={`${PART} flex gap-2.5 lg:top-32 lg:left-15`}>
          <CollapsibleTrigger
            render={
              <button
                type="button"
                className={cn(buttonVariants({ className: `${TEXT_BUTTON} gap-2.5` }))}
              />
            }
          >
            {t("filters.heading")}
            <ExpanderArrow />
          </CollapsibleTrigger>
          {hasGwent ? (
            <Button
              aria-expanded={gwentOpen}
              className={`${TEXT_BUTTON} gap-2.5`}
              onClick={() => {
                setGwentOpen(!gwentOpen);
                if (!gwentOpen) setLegendOpen(false);
              }}
            >
              {t("gwent.checklist.heading")}
              <ExpanderArrow />
            </Button>
          ) : null}
        </div>
        <CollapsiblePanel
          keepMounted
          render={<section aria-label={t("filters.heading")} data-map-cover="left" />}
          className={`${PART} lg:top-46.5 lg:left-15`}
        >
          <div
            className={`${PANEL_SOLID} relative max-h-w3-legend-desktop w-(--spacing-w3-legend-wide) overflow-hidden`}
          >
            <div
              className={cn(
                "max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 [scrollbar-color:var(--w3-scroll-thumb-inner)_var(--w3-scroll-track)] [scrollbar-width:thin]",
                (catalog.hasContainers ||
                  catalog.herbs !== undefined ||
                  catalog.merchants !== undefined) &&
                  "pb-6",
              )}
            >
              {filterPanel}
            </div>
          </div>
        </CollapsiblePanel>
      </Collapsible>
      {hasGwent && gwentOpen ? (
        <div data-map-cover="left" className={`${PART} lg:top-46.5 lg:left-15`}>
          <div
            className={`${PANEL_SOLID} relative max-h-w3-legend-desktop w-(--spacing-w3-legend-wide) overflow-hidden`}
          >
            <div className="max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 [scrollbar-color:var(--w3-scroll-thumb-inner)_var(--w3-scroll-track)] [scrollbar-width:thin]">
              {checklist}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
  const desktopBottom = (
    <div className={STAGE}>
      <div aria-hidden="true" className="absolute inset-0 w3-vignette" />
      {dialogOpen ? null : (
        <ShortcutHintBar
          hints={
            shortcutKey !== undefined && found(progress, shortcutKey)
              ? { markFound: t("progress.unmark") }
              : questTarget
                ? { markFound: t("progress.markDone") }
                : {}
          }
        />
      )}
      <div
        data-label-cover=""
        className={`${PART} flex flex-col items-start gap-1 lg:bottom-17 lg:left-15`}
      >
        {helpButton}
        {viewToggles}
      </div>
      {featureCard === null ? null : (
        <div
          key={vendor?.id ?? search.sel}
          ref={setCardBox}
          data-map-cover="bottom"
          className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-h-[calc(100dvh-var(--spacing-w3-card-bottom)-var(--spacing-w3-edge-gutter))] lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))] lg:overflow-y-auto lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
        >
          {featureCard}
        </div>
      )}
      {startCard === null ? null : (
        <div
          key={cardKey}
          ref={setCardBox}
          data-map-cover="bottom"
          className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-edge-gutter))] lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
        >
          {startCard}
        </div>
      )}
    </div>
  );

  // Below 64 rem (docs/ui.md section 9.4).
  const card = featureCard ?? startCard;
  const topRow = (
    <MapTopRow
      searchOpen={searchOpen}
      onSearchOpenChange={(open) => {
        setSearchOpen(open);
        if (open) requestAnimationFrame(() => searchField.current?.focus());
      }}
      start={
        <>
          <WorldViewLink />
          <RegionSwitcher
            current={id}
            name={name}
            regions={successOf(entry)?.regions ?? []}
            strings={strings}
          />
        </>
      }
      search={searchBox}
    />
  );
  const panels = (
    <PanelTabs
      value={shownTab}
      onPanelFocus={() => {
        if (layout === "sheet" && snap === PEEK) moveSheet(HALF);
      }}
      questKeys={quests === undefined ? undefined : ariaKeys(["quests"])}
      filterKeys={ariaKeys(["filters"])}
      onValueChange={(tab) => {
        if (tab !== "card") showPanel(tab);
        else {
          setCardFront(true);
          moveSheet(snap === PEEK ? HALF : snap);
        }
      }}
      card={
        card === null ? undefined : (
          <div key={cardKey} ref={setCardBox}>
            {card}
          </div>
        )
      }
      quests={
        <div ref={journalPanel} className="flex min-h-0 flex-1 flex-col">
          {journal}
          {questFailure}
        </div>
      }
      gwent={hasGwent ? checklist : undefined}
      filters={
        <div className="flex flex-col items-start gap-2.5">
          <div className="w-full">{filterPanel}</div>
          {viewToggles}
          {helpButton}
          <Attribution className="px-1" />
        </div>
      }
    />
  );
  const phoneBefore =
    layout === "side" ? (
      <aside
        aria-label={t("layout.panels")}
        data-label-cover=""
        className="absolute inset-y-0 left-0 z-20 flex w-w3-side-panel flex-col gap-2.5 w3-frame bg-w3-panel-solid p-2.5"
      >
        {topRow}
        <ProgressNotice />
        {panels}
      </aside>
    ) : (
      <div
        data-map-cover="top"
        className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex flex-col gap-2.5 *:pointer-events-auto"
      >
        {topRow}
        <ProgressNotice className="bg-w3-panel-solid p-1 text-center" />
      </div>
    );
  const phoneAfter = (
    <>
      {tracker === null ? null : (
        <div
          data-map-cover="top"
          className="pointer-events-none absolute right-2.5 z-15 flex flex-col sheet:top-w3-top-row sheet:max-h-[40svh] sheet:max-w-[calc(100%-5.25rem)] side:top-2.5 side:max-h-[60svh] side:max-w-[calc(100%-var(--spacing-w3-side-panel)-5.25rem)]"
        >
          {tracker}
        </div>
      )}
      {layout === "sheet" ? (
        <>
          {/* Stands for the sheet at the height it rests at, for the map's open part. */}
          <div
            aria-hidden="true"
            data-map-cover="bottom"
            className={`pointer-events-none absolute inset-x-0 bottom-0 ${snap === PEEK ? "h-w3-sheet-peek" : snap === HALF ? "h-[50dvh]" : "h-[calc(100dvh-var(--spacing-w3-top-row))]"}`}
          />
          <PanelSheet snap={snap} onSnapChange={moveSheet} onEscape={close}>
            {panels}
          </PanelSheet>
        </>
      ) : null}
    </>
  );

  const screen = (
    <div
      className={`${MAP_SCREEN} lg:[--spacing-w3-left-clearance:calc(--spacing(16)+var(--spacing-w3-legend-wide)+var(--spacing-w3-edge-gutter))] lg:has-[[data-overview-viewport]]:[--spacing-w3-journal-bottom:--spacing(79)] 2xl:[--spacing-w3-legend-wide:--spacing(128)]`}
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
          // The desktop legend has its own toggle; F stays a key of the panels below 64 rem.
          filters: dialogOpen || desktop ? undefined : () => togglePanel("filters"),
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
              : () =>
                  void editProgress?.((current) => {
                    const keys = shortcutKeys.filter((key) => key !== undefined);
                    const marked = !keys.every((key) => found(current, key));
                    return keys.reduce((next, key) => setFound(next, key, marked), current);
                  }),
        }}
      />
      {desktop ? desktopTop : phoneBefore}
      <div className={MAP_BOX}>
        <AtlasMap
          region={region}
          camera={camera ?? restored}
          onMapReady={(ready) => {
            mapRegion.current = id;
            setMap(ready);
          }}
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
              placeName={planPlaceName}
              panels={panelState}
            />
          )}
          {features === undefined ? null : (
            <FeatureLayer
              features={layerPins}
              regionPins={features}
              filters={filters}
              selected={mapSelection(search.sel, mapPins, gwent, filters)}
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
          {cardHere.points.length === 0 ? null : <CardSourceLayer points={cardHere.points} />}
          {cardPins.length === 0 ? null : (
            <FeatureLayer
              features={cardPins}
              filters={ownSwitchFilters(NO_EXPANSIONS)}
              selected={search.sel}
              art={art}
              labels={labels}
              indoor={indoorPins}
            />
          )}
          {quests === undefined ? null : (
            <ObjectiveLayer
              markers={drawnMarkers}
              chosen={startQuest?.id}
              focused={focusedRow?.ids}
            />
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
          {/* Below 64 rem the card sits in the panels, which the overview stays clear of anyway. */}
          <RegionOverview
            region={region}
            card={desktop ? cardBox : null}
            zoomKeys={{ in: ariaKeys(["zoomIn"]), out: ariaKeys(["zoomOut"]) }}
          />
        </AtlasMap>
      </div>
      {desktop ? desktopBottom : phoneAfter}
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
