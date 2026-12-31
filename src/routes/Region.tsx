import { useAtom, useAtomMount, useAtomSet, useAtomValue } from "@effect/atom-react";
import { Link, useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import type { SnapPoint } from "@ui-sdk/react/drawer";
import { cn } from "cn";
import { memoize } from "effect/Function";
import { Atom } from "effect/reactivity";
import { KeyboardIcon } from "lucide-react";
import type OlMap from "ol/Map";
import { boundingExtent } from "ol/extent";
import {
  lazy,
  Suspense,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { Button, buttonVariants } from "../components/ui/button.tsx";
import { DialogTrigger } from "../components/ui/dialog.tsx";
import {
  activeLocaleAtom,
  atlasUrl,
  entryAtom,
  failureOf,
  featuresAtom,
  interiorsAtom,
  isSettledFailure,
  legendAtom,
  lootAtom,
  questsAtom,
  regionAtom,
  searchAtom,
  stringsAtom,
  successOf,
  useDataAtom,
  useDeferredDataAtom,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { pinsById } from "../data/by-id.ts";
import { cardTitle, namedPlaces, nearestPlace } from "../data/card-title.ts";
import { featureLabel, namedItemText, pinTypeLabel, plainGameText, textOf } from "../data/names.ts";
import {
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
  type BestiaryId,
  type Feature,
  type FeatureId,
  type FloorId,
  type InteriorId,
  type ObjectiveId,
  type Quest,
  type RegionId,
  type StringId,
} from "../data/schema.ts";
import type { ItemSourcesState } from "../items/ItemSourcesPanel.tsx";
import { RowPlace } from "../items/selected-row.ts";
import type { ItemSetState } from "../items/ItemSetPanel.tsx";
import { OpenItem } from "../items/open-item.ts";
import { IndoorMaps, planInView } from "../interiors/IndoorMaps.tsx";
import { levelWords } from "../interiors/level-words.ts";
import { BUILDING_MAX_RESOLUTION, CAVE_MAX_RESOLUTION } from "../interiors/overlay.ts";
import {
  findPlan,
  nearestPlace as nearestPlanPlace,
  indoorAt,
  isBuilding,
  nearestLevel,
  type Plan,
} from "../interiors/plans.ts";
import { openPlace, showInOpen } from "../interiors/go-inside.ts";
import { WithShownLevels } from "../interiors/WithShownLevels.tsx";
import { useIndoorFloor } from "../interiors/useIndoorFloor.ts";
import { coveredBoxes, fitOpen, levelAtLeast, showOpen } from "../interiors/go-inside.ts";
import { entranceFloors } from "../interiors/model.ts";
import { sceneEntrances } from "../interiors/scene-entrances.ts";
import { sceneLoot } from "../interiors/scene-loot.ts";
import { sceneRooms } from "../interiors/scene-rooms.ts";
import { AtlasMap, type AtlasMapProps } from "../map/AtlasMap.tsx";
import { PIN_ZOOM, readCamera as cameraOfView } from "../map/camera.ts";
import { isFastTravel, NO_INDOOR } from "../map/features.ts";
import { stepPin } from "../map/selection.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { isVisible, ownSwitchFilters } from "../map/filters.ts";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { zoomBy } from "../map/motion.ts";
import { usePinArt } from "../map/pin-art.ts";
import { monsterPinArt, monsterViewArt } from "../map/monsters.ts";
import { useEntityKeys } from "../seo/entity-keys.ts";
import { releaseServerEntry } from "../seo/server-entry.ts";
import { rememberEntityRegion } from "../seo/site-rewrite.ts";
import { OpenMonster } from "../monsters/open-monster.ts";
import { spawnTitle, useMonsters } from "../monsters/useMonsters.ts";
import { layerExtent } from "../map/region.ts";
import { siteAtom, useRegionGuide } from "../seo/page-atoms.ts";
import { entityKey, parseEntityPath } from "../seo/site.ts";
import { RegionOverview } from "../map/RegionOverview.tsx";
import { SceneMode } from "../scene/SceneMode.tsx";
import { DEFAULT_VIEW } from "../scene/view.ts";
import {
  mapMarkers,
  markersOnLevels,
  objectiveRows,
  questPoints,
  startMarkers,
  type Focus,
} from "../quests/model.ts";
import { fitQuest, QUEST_CLOSEST_RESOLUTION } from "../quests/quest-camera.ts";
import { ObjectiveLayer } from "../quests/ObjectiveLayer.tsx";
import { useTrackerClearance } from "./tracker-clearance.ts";
import { MapShortcuts } from "../shortcuts/MapShortcuts.tsx";
import { ShortcutHelp } from "../shortcuts/ShortcutHelp.tsx";
import { ShortcutsProvider } from "../shortcuts/ShortcutsProvider.tsx";
import { useShortcutAria, useShortcutTooltip } from "../shortcuts/useShortcutAria.ts";
import { FeatureProgressAliases, progressKeyOf } from "../state/feature-progress.ts";
import {
  collapsedFilterGroupsAtom,
  DEFAULT_FILTERS,
  filtersAtom,
  type Filters,
  lastViewAtom,
  leftTabAtom,
  type LeftTab,
  panelOpenAtom,
  type StoredView,
  placeNamesAtom,
  sceneAtom,
  spoilersAtom,
} from "../state/preferences.ts";
import { found, objectiveProgressKey, questProgressKey } from "../state/progress-model.ts";
import { editProgressAtom, progressAtom, progressStorageAtom } from "../state/progress-storage.ts";
import {
  itemOf,
  itemsOf,
  itemParam,
  itemsParam,
  parseRegionSearch,
  sceneSearch,
  useHasCamera,
  useReadCamera,
  useReadScene,
  useSceneOn,
  useRegionCamera,
  useRegionParam,
  useRegionSearch,
} from "../state/url.ts";
import { PANEL_GLASS, PANEL_SCROLL } from "../ui/classes.ts";
import { gwentAtom } from "../gwent/gwent-data.ts";
import { OpenQuest } from "../quests/open-quest.ts";
import { mapSelection, withoutPairedPlayers } from "../gwent/pairing.ts";
import { usePixelRatio } from "../ui/gameUi.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { usePageTitle } from "../ui/page-title.ts";
import { ProgressNotice } from "../ui/ProgressNotice.tsx";
import {
  knownBestiaryAtom,
  learnedRecipesAtom,
  noRecipesAtom,
  saveBestiaryAtom,
  shownSaveAtom,
  saveDecidesAtom,
  saveKnowsOf,
} from "../saves/save-view.ts";
import { useOwnedLine } from "../saves/use-owned.ts";
import { cachedModule, useOptionalModule, usePanelSwap } from "../ui/use-panel-swap.ts";
import { RegionShell } from "../ui/RegionShell.tsx";
import { useRegionName } from "../ui/region-name.ts";
import { RegionSwitcher } from "../ui/RegionSwitcher.tsx";
import { WorldViewLink } from "../ui/WorldViewLink.tsx";
import { loadSaveUi } from "../saves/use-save-ui.ts";
import { Attribution } from "../ui/Attribution.tsx";
import { useLayout } from "../ui/layout.ts";
import { HALF, LeftPanel, MapTopRow, PanelTabs, PEEK, type PanelTab } from "../ui/MapPanels.tsx";
import type { PanelSheetProps } from "../ui/PanelSheet.tsx";
import {
  loadCards,
  loadEntryDialog,
  loadFilters,
  loadItemSources,
  loadMonsterView,
  loadProgressSettings,
  loadQuestTracker,
  loadSearchBox,
} from "../ui/panel-loaders.ts";
import { loadEntry, loadItemDialog, loadItemPanels, warm } from "../ui/prepare.ts";
import { getLoadedPanelSheet, loadPanelSheet } from "../ui/panel-sheet-loader.ts";
import { useCopyLink } from "../state/useCopyLink.ts";
import { CopyLinkStatus } from "../ui/CopyLinkStatus.tsx";

// Deferred feature views: loaded only when the user opens them or arrives with their URL state.
const LazyMonsterEntry = lazy(() => loadEntry().then((mod) => ({ default: mod.MonsterEntry })));
const LazyEntryDialog = lazy(() => loadEntryDialog().then((mod) => ({ default: mod.EntryDialog })));
const LazyItemDialog = lazy(() => loadItemDialog().then((mod) => ({ default: mod.ItemDialog })));
const LazyItemSourcesView = lazy(() =>
  loadItemPanels().then((mod) => ({ default: mod.ItemSourcesView })),
);
const itemViewModule = cachedModule(loadItemSources);
const LazyItemSetPanel = lazy(() =>
  loadItemPanels().then((mod) => ({ default: mod.ItemSetPanel })),
);
const LazySetItemsNote = lazy(() =>
  loadItemPanels().then((mod) => ({ default: mod.SetItemsNote })),
);
const LazyMerchantDetails = lazy(() =>
  loadItemPanels().then((mod) => ({ default: mod.MerchantDetails })),
);
const LazyContainerContents = lazy(() =>
  loadItemPanels().then((mod) => ({ default: mod.ContainerContents })),
);
const LazyTreasureGuardians = lazy(() =>
  loadItemPanels().then((mod) => ({ default: mod.TreasureGuardians })),
);
const LazyMonsterCard = lazy(() => loadItemPanels().then((mod) => ({ default: mod.MonsterCard })));
const LazyMonsterView = lazy(() => loadMonsterView().then((mod) => ({ default: mod.MonsterView })));
const LazyFeatureCard = lazy(() => loadCards().then((mod) => ({ default: mod.FeatureCard })));
const LazyQuestStartCard = lazy(() => loadCards().then((mod) => ({ default: mod.QuestStartCard })));
const LazyChosenCardNote = lazy(() => loadCards().then((mod) => ({ default: mod.ChosenCardNote })));
const LazyNestMonsters = lazy(() => loadCards().then((mod) => ({ default: mod.NestMonsters })));
const LazyQuestTracker = lazy(() =>
  loadQuestTracker().then((mod) => ({ default: mod.QuestTracker })),
);
const LazyTrackerTitle = lazy(() =>
  loadQuestTracker().then((mod) => ({ default: mod.TrackerTitle })),
);
const LazySearchBox = lazy(() => loadSearchBox().then((mod) => ({ default: mod.SearchBox })));
const LazySaveMapLayers = lazy(() => loadSaveUi().then((mod) => ({ default: mod.SaveMapLayers })));
const ProgressSettings = lazy(() =>
  loadProgressSettings().then((mod) => ({ default: mod.ProgressSettings })),
);
const LazyPanelSheet = lazy(() => loadPanelSheet().then((Sheet) => ({ default: Sheet })));

function RegionPanelSheet(props: PanelSheetProps): ReactNode {
  // Switching component types after a resize-triggered load would remount the focused drawer.
  const [Sheet] = useState(() => getLoadedPanelSheet() ?? LazyPanelSheet);
  return (
    <Suspense fallback={null}>
      <Sheet {...props} />
    </Suspense>
  );
}

// The map fills the window at every width; from 64 rem its panels float over it, and below it
// they sit in a side panel or a bottom sheet (docs/ui.md section 9.4).
const MAP_SCREEN = "fixed inset-0";
const MAP_BOX = "absolute inset-0 overflow-hidden side:left-w3-side-panel";
const STAGE = "pointer-events-none absolute inset-0 overflow-hidden";
const PART = "pointer-events-auto z-10 lg:absolute";
const STATE = `${MAP_SCREEN} flex items-center justify-center p-2.5`;
const EMPTY_PINS: ReadonlyArray<Feature> = [];
const CLOSED_VIEW = { item: undefined, items: undefined, monster: undefined };
// An item's sources answer no legend row: the user asked for them (docs/ui.md section 6.22).
const EVERY_PIN: Filters = { hiddenCategories: [], hiddenExpansions: [] };
const withCatalogPins = memoize((features: ReadonlyArray<Feature>) =>
  memoize((pins: ReadonlyArray<Feature>) => features.concat(pins)),
);
const isStored = (view: StoredView | undefined): boolean => view !== undefined;

// Keeps map focus subscription out of RegionPage so focusing or blurring the map never re-renders the page.
function RegionMapShortcuts(props: {
  readonly map: OlMap | undefined;
  readonly dialogOpen: boolean;
  readonly onStepPin: (direction: 1 | -1) => void;
  readonly handlers: Omit<
    ComponentProps<typeof MapShortcuts>["handlers"],
    "nextPin" | "previousPin"
  >;
}): ReactNode {
  const mapFocused = useSyncExternalStore(
    subscribeFocus,
    () => props.map !== undefined && document.activeElement === props.map.getTargetElement(),
  );
  return (
    <MapShortcuts
      handlers={{
        ...props.handlers,
        nextPin: props.dialogOpen || !mapFocused ? undefined : () => props.onStepPin(1),
        previousPin: props.dialogOpen || !mapFocused ? undefined : () => props.onStepPin(-1),
      }}
    />
  );
}

type ElementAtom = Atom.Atom<HTMLDivElement | null>;

interface CardPlacement {
  readonly cardAtom: ElementAtom;
  readonly desktop: boolean;
}

// Keeps card/tracker DOM box updates out of RegionPage state so opening or closing a card skips a second full render.
function TrackerClearance(props: CardPlacement & { readonly trackerAtom: ElementAtom }): null {
  const tracker = useAtomValue(props.trackerAtom);
  const card = useAtomValue(props.cardAtom);
  useTrackerClearance(tracker, props.desktop ? card : null);
  return null;
}

function OverviewWithCard(
  props: CardPlacement & Required<Omit<ComponentProps<typeof RegionOverview>, "card">>,
): ReactNode {
  const card = useAtomValue(props.cardAtom);
  return (
    <RegionOverview
      region={props.region}
      card={props.desktop ? card : null}
      zoomKeys={props.zoomKeys}
      onCopyView={props.onCopyView}
      sheetFull={props.sheetFull}
      art={props.art}
      shortcuts={props.shortcuts}
      hasScene={props.hasScene}
    />
  );
}

// The one part of the page that follows the camera, so a pan or zoom renders the map alone; the
// children are the page's elements, which React then skips.
function CameraMap(
  props: Omit<AtlasMapProps, "camera" | "scene"> & {
    readonly id: RegionId;
    readonly hasScene: boolean;
  },
): ReactNode {
  const { id, hasScene, ...rest } = props;
  const scene = useSceneOn() && hasScene;
  const camera = useRegionCamera();
  const lastView = useAtomValue(lastViewAtom(id));
  return <AtlasMap {...rest} camera={camera ?? lastView} scene={scene} />;
}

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

// The tracker keeps clear of the left column (docs/ui.md §6.13).
const TRACKER_WIDTH =
  "lg:max-w-[calc(100%-var(--spacing-w3-left-clearance)-var(--spacing-w3-journal-right))]";

function RegionPage(): ReactNode {
  const { t, i18n } = useTranslation();
  const id = useRegionParam();
  const result = useDataAtom(regionAtom(id));
  const entry = useDataAtom(entryAtom);
  const stringsResult = useDataAtom(stringsAtom(useAtomValue(activeLocaleAtom)));
  const featuresResult = useDataAtom(featuresAtom(id));
  const interiorIndex = successOf(useDataAtom(interiorsAtom(id)));
  const questsResult = useDataAtom(questsAtom(id));
  const quests = successOf(questsResult);
  const legend = successOf(useDataAtom(legendAtom));
  const pixelRatio = usePixelRatio();
  const art = usePinArt(id, pixelRatio);
  const filters = useAtomValue(filtersAtom);
  const collapsedGroups = useAtomValue(collapsedFilterGroupsAtom);
  const storage = useAtomValue(progressStorageAtom);
  // What shows; marking writes the manual source, so the M hint reads that one.
  const progress = useAtomValue(progressAtom);
  const activeSave = useAtomValue(shownSaveAtom);
  const saveDecides = useAtomValue(saveDecidesAtom);
  const saveKnows = saveKnowsOf(activeSave, filters);
  const saveBestiary = useAtomValue(saveBestiaryAtom);
  const knownBestiary = useAtomValue(knownBestiaryAtom);
  const objectiveDone = (objective: ObjectiveId) =>
    found(progress, objectiveProgressKey(objective));
  const editProgress = useAtomValue(editProgressAtom);
  const placeNames = useAtomValue(placeNamesAtom);
  const spoilers = useAtomValue(spoilersAtom);
  const setLastView = useAtomSet(lastViewAtom(id));
  const viewStored = useAtomValue(lastViewAtom(id), isStored);
  const hasCamera = useHasCamera();
  const readCamera = useReadCamera();
  const readScene = useReadScene();
  const [map, setMap] = useState<OlMap>();
  // The region the map was made for: one render can still hold the last region's map.
  const mapRegion = useRef<RegionId>(undefined);
  const searchField = useRef<HTMLInputElement>(null);
  const wantSearchFocus = useRef(false);
  const attachSearchField = (node: HTMLInputElement | null) => {
    searchField.current = node;
    if (node !== null && wantSearchFocus.current) {
      wantSearchFocus.current = false;
      node.focus();
    }
  };
  const ariaKeys = useShortcutAria();
  const shortcutTooltip = useShortcutTooltip();
  // Keep each dialog mounted after its first use so it can restore focus on close.
  const [helpOpen, setHelpOpen] = useState(false);
  const [progressOpen, setProgressOpen] = useState<boolean>();
  const [helpReturnFocus, setHelpReturnFocus] = useState<HTMLElement>();
  const layout = useLayout();
  const desktop = layout === "desktop";
  // Desktop shows SearchBox immediately; start loading it in parallel with the region manifest.
  useEffect(() => {
    if (desktop) warm(loadSearchBox());
  }, [desktop]);
  const [pinStatus, setPinStatus] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [viewPanelBox, setViewPanelBox] = useState<HTMLElement | null>(null);
  const focusView = useRef<string>(undefined);
  // The left panel's tab, on the desktop and below 64 rem, where the card can be in front of it,
  // and how far the sheet is raised (docs/ui.md sections 9.2 and 9.4).
  const [panelTab, setPanelTab] = useAtom(leftTabAtom);
  const [cardFront, setCardFront] = useState(true);
  const [snap, setSnap] = useState<SnapPoint>(PEEK);
  const [lowerOnClose, setLowerOnClose] = useState(false);
  const [shownCard, setShownCard] = useState<string>();
  const [panelOpen, setPanelOpen] = useAtom(panelOpenAtom);
  const panelTabs = useRef<HTMLDivElement>(null);
  const leftPanelBox = useRef<HTMLDivElement>(null);
  const journalPanel = useRef<HTMLDivElement>(null);
  const focusQuest = useRef<QuestId>(undefined);
  const [cardBoxAtom] = useState(() => Atom.make<HTMLDivElement | null>(null));
  const [trackerBoxAtom] = useState(() => Atom.make<HTMLDivElement | null>(null));
  useAtomMount(cardBoxAtom);
  useAtomMount(trackerBoxAtom);
  const setCardBoxAtom = useAtomSet(cardBoxAtom);
  const setTrackerBox = useAtomSet(trackerBoxAtom);
  const cardBoxRef = useRef<HTMLDivElement | null>(null);
  const setCardBox = (node: HTMLDivElement | null) => {
    cardBoxRef.current = node;
    setCardBoxAtom(node);
  };
  const { search, setSearch, writeSearch, historyState } = useRegionSearch();
  // Region remounts on a region change. Capture the link before the map writes its first camera.
  const [arrival] = useState(() => ({
    region: id,
    camera: hasCamera,
    sel: search.sel,
    start: search.start,
    floor: search.floor,
    quest:
      hasCamera || search.sel !== undefined || search.start !== undefined
        ? undefined
        : search.quest,
  }));
  const linkedPin = arrival.sel !== undefined || arrival.start !== undefined;
  const claimFloor = useEffectEvent(() => {
    if (!arrival.camera && linkedPin && arrival.floor !== undefined)
      setSearch({}, { replace: true, state: { floorBy: "selection" } });
  });
  useEffect(() => {
    claimFloor();
  }, []);
  const copyLink = useCopyLink(id);
  const navigate = useNavigate();
  const { labels } = useAtomValue(regionNamesAtom(id));
  const strings = successOf(stringsResult);
  const region = successOf(result);
  const listed = successOf(entry)?.regions.find((candidate) => candidate.id === id);
  const regionFeatures = successOf(featuresResult)?.features;
  const scene = useSceneOn() && listed?.scene !== undefined;
  // On a direct 3D visit, download the controller while the region and its map are starting.
  const prepareScene = scene && map === undefined;
  useEffect(() => {
    if (prepareScene) warm(import("../scene/controller.ts"));
  }, [prepareScene]);
  const { features: sites, index: linkedIndex } = scene
    ? sceneEntrances(regionFeatures, interiorIndex)
    : { features: regionFeatures, index: interiorIndex };
  const index = scene && linkedIndex ? sceneRooms(linkedIndex) : linkedIndex;
  const chosenPlan =
    index === undefined || search.floor === undefined ? undefined : findPlan(index, search.floor);
  // A neighbouring storey's picture is no substitute for the selected room's 3D geometry.
  const sceneLevel = scene ? indoorAt(index, search.floor)?.level : undefined;
  const cutaway = sceneLevel === undefined ? undefined : chosenPlan;
  const indoor = useIndoorFloor({ index, map });
  // The item view (docs/ui.md section 6.22): the item's sources from the search file, and Show on
  // map's items (section 6.25). Computed before useCatalog so herb item sources load herbs at once.
  const monsterId = search.monster;

  const itemName = monsterId === undefined ? itemOf(search) : undefined;
  const listSelected = itemName !== undefined && historyState?.listedItem === itemName;
  const arrivingRow = useRef(listSelected ? itemName : undefined);
  const selectedSet = listSelected ? historyState?.listedSet : undefined;
  const equippedSelected = listSelected && historyState?.listedEquipped === true;
  const itemNames =
    itemName === undefined && monsterId === undefined ? itemsOf(search) : selectedSet;
  const itemOpen = itemName !== undefined || itemNames !== undefined;
  const viewOpen =
    itemNames !== undefined || monsterId !== undefined || (!listSelected && itemOpen);
  const searchResult = useOptionalDataAtom(itemOpen, searchAtom);
  const searchFile = successOf(searchResult);
  const { panel: itemView } = useOptionalModule(itemOpen, itemViewModule);
  const itemFound =
    itemName === undefined || searchFile === undefined || itemView === undefined
      ? undefined
      : itemView.findSources(searchFile, itemName);
  const shownSet =
    itemNames === undefined || searchFile === undefined || itemView === undefined
      ? undefined
      : itemView.setSources(searchFile, itemNames);
  // Naming saved recipes can fetch the catalogue, so wait for a crafted selection.
  const learnedNames = useAtomValue(
    listSelected && (itemFound?.crafted.length ?? 0) > 0 ? learnedRecipesAtom : noRecipesAtom,
  );
  const listedCraft =
    listSelected && itemFound && searchFile && learnedNames && itemView
      ? itemView.listedSources(searchFile, itemFound, (diagram) => learnedNames.has(diagram))
      : undefined;
  const viewFound = listedCraft ?? itemFound ?? shownSet;
  const itemRegion = searchFile?.regions.indexOf(id) ?? -1;
  const herbsWanted =
    viewFound?.sources.some(({ spot }) => spot.region === itemRegion && spot._tag === "Herb") ===
    true;
  const catalog = useCatalog(
    id,
    search.sel,
    strings,
    {
      hasHerbs: region?.manifest.hasHerbs === true,
      canPrefetchHerbs: map !== undefined && region?.manifest.files.herbs !== undefined,
      // An open Herbs group shows its rows at once (docs/ui.md section 6.5).
      herbsWanted: herbsWanted || !collapsedGroups.includes("herbs"),
    },
    scene,
  );
  const features =
    scene && sites && catalog.containers ? sceneLoot(sites, catalog.containers, cutaway) : sites;
  const selected =
    features === undefined || search.sel === undefined
      ? undefined
      : pinsById(features).get(search.sel);
  const hasGwent = successOf(entry)?.gwent !== undefined;
  const hasItems = successOf(entry)?.search !== undefined;
  const hasBestiary = successOf(entry)?.bestiary !== undefined;
  const guide = useRegionGuide(id);
  const site = useAtomValue(siteAtom);
  const leftTab: LeftTab =
    (panelTab === "gwent" && !hasGwent) ||
    (panelTab === "items" && !hasItems) ||
    (panelTab === "bestiary" && !hasBestiary) ||
    (panelTab === "guide" && guide?.body === undefined)
      ? "filters"
      : panelTab;
  const raised = layout === "side" || snap !== PEEK;
  const desktopPanelOpen = panelOpen && !viewOpen;
  // Only the tab strip shows at peek, but cross-region list arrivals restore focus via their row.
  const panelNeeded = desktop ? desktopPanelOpen : raised || listSelected;
  const monsters = useMonsters(
    id,
    search.sel,
    strings,
    panelNeeded && (leftTab === "filters" || leftTab === "bestiary"),
    monsterId,
  );
  const spawn = monsters.spawn;
  const spawnName =
    spawn === undefined || monsters.index === undefined
      ? undefined
      : spawnTitle(spawn, monsters.index, strings);
  const monsterArt =
    monsters.index === undefined ||
    (monsters.pins.length === 0 &&
      monsters.selectionPins.length === 0 &&
      monsters.viewPins.length === 0)
      ? undefined
      : monsterPinArt(monsters.index.file, pixelRatio, art);
  const vendor = catalog.vendor?.merchant;
  const plant = catalog.herb;
  const herbOwned = useOwnedLine(plant?.kind.item);
  const containerFloorRow = catalog.containerFloorRow;
  const selectedLabel =
    selected !== undefined
      ? featureLabel(selected, strings, legend)
      : vendor !== undefined && catalog.merchants !== undefined
        ? merchantName(vendor, catalog.merchants, strings)
        : plant !== undefined
          ? herbName(plant.kind, strings)
          : spawnName !== undefined
            ? spawnName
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
  // A spawn of one entry has that monster's page.
  const guideTitle =
    gameNamed && selectedLabel !== typeName
      ? selectedLabel
      : spawn?.entries.length === 1
        ? spawnName
        : undefined;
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
              spawn?.position ??
              catalog.container?.container.position ??
              containerFloorRow?.position,
          ),
        });
  const itemState: ItemSourcesState =
    searchFile !== undefined
      ? itemView === undefined
        ? { _tag: "loading" }
        : { _tag: "ready", file: searchFile, found: itemFound }
      : isSettledFailure(searchResult) || searchResult._tag === "Success"
        ? { _tag: "failed" }
        : { _tag: "loading" };
  // Drops, quest loot and unplaced shops come from the loot tables (docs/ui.md 6.22).
  const itemLoot = successOf(useOptionalDataAtom(itemName !== undefined, lootAtom));
  const setState: ItemSetState =
    shownSet !== undefined && searchFile !== undefined
      ? { _tag: "ready", file: searchFile, found: shownSet }
      : itemState._tag === "ready"
        ? { _tag: "failed" }
        : itemState;
  const itemPins =
    viewFound === undefined || itemView === undefined
      ? EMPTY_PINS
      : itemView.regionSourcePins(
          viewFound,
          itemRegion,
          features ?? EMPTY_PINS,
          catalog.pins,
          catalog.herbRows,
          strings,
          legend,
        );
  const itemReady =
    viewFound !== undefined &&
    learnedNames !== undefined &&
    features !== undefined &&
    (!herbsWanted || catalog.herbsSettled);
  const monsterPins =
    monsterId === undefined
      ? EMPTY_PINS
      : [
          ...monsters.viewPins,
          ...(features ?? EMPTY_PINS).filter(({ id }) => monsters.nests.has(id)),
        ];
  const sourcePins = monsterId === undefined ? itemPins : monsterPins;
  const sourceReady =
    monsterId === undefined
      ? itemReady
      : monsters.file !== undefined && features !== undefined && monsters.index !== undefined;
  const featureKey = (id: FeatureId) => progressKeyOf(catalog.progressAliases, id);
  const selectedKey =
    search.sel !== undefined &&
    (selected !== undefined ||
      plant !== undefined ||
      vendor !== undefined ||
      catalog.container !== undefined)
      ? featureKey(search.sel)
      : undefined;
  // The open quest's own start shows no second card: the journal already holds it.
  const selectedStart =
    search.start === undefined ? undefined : quests?.quests.find(({ id }) => id === search.start);
  const startQuest =
    selectedLabel === undefined && search.start !== search.quest ? selectedStart : undefined;
  const starts = selectedStart === undefined ? [] : startMarkers(selectedStart);
  const startFloor =
    historyState?.startFloor === undefined ? arrival.floor : (historyState.startFloor ?? undefined);
  const startMarker = starts.find((marker) => marker.floorId === startFloor) ?? starts[0];
  // A new card comes to the front and raises a resting sheet, which its closing lowers again.
  const pinPending = search.sel !== undefined && featuresResult._tag === "Initial";
  const cardKey =
    selectedLabel !== undefined || pinPending ? (vendor?.id ?? search.sel) : startQuest?.id;
  if (!desktop && cardKey !== shownCard) {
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
  const shownTab: PanelTab = cardKey !== undefined && cardFront ? "card" : leftTab;
  const sheetFull = layout === "sheet" && snap !== PEEK && snap !== HALF;
  const tabsOpen = panelNeeded && (desktop || shownTab !== "card");
  const bestiaryShown = tabsOpen && leftTab === "bestiary";
  const router = useRouter();
  // Removing focused search during commit skips React's focusout handling and retains the old map.
  useEffect(
    () =>
      router.subscribe("onBeforeNavigate", ({ pathChanged }) => {
        if (pathChanged) searchField.current?.blur();
      }),
    [router],
  );
  const [entryOpener, setEntryOpener] = useState<HTMLElement>();
  const showEntry = (entity: string, opener: HTMLElement) => {
    rememberEntityRegion(entity, id);
    // A bridge press need not focus its link, leaving the dialog no focus to restore.
    if (document.activeElement === document.body) opener.focus({ preventScroll: true });
    setEntryOpener(opener);
    setSearch({ entity });
  };
  const entryPushed = useRouterState({
    select: ({ location }) => location.state.entryPushed === true,
  });
  const closeEntry = () => {
    if (entryPushed) router.history.back();
    else setSearch({ entity: undefined }, { replace: true });
  };

  const gwentShown = tabsOpen && leftTab === "gwent";
  const gwentImmediate =
    gwentShown ||
    itemFound?.kind === "card" ||
    search.sel?.startsWith(`${id}/GwentPlayer/`) === true ||
    vendor !== undefined;
  const gwentResult = useDeferredDataAtom(gwentImmediate, map !== undefined && hasGwent, gwentAtom);
  const gwent = successOf(gwentResult);
  const rows = useOptionalDataAtom(tabsOpen && leftTab === "items", searchAtom);
  const {
    current: displayedTab,
    pending: tabPending,
    FiltersTab,
    SeoArticle,
    ItemBrowser,
    BestiaryBrowser,
    GwentChecklist,
    QuestPanel,
  } = usePanelSwap(
    leftTab,
    // Back after a reload can recreate the document with the journal selected at peek.
    tabsOpen || (layout === "sheet" && shownTab === "quests"),
    (leftTab === "items" && rows._tag === "Initial") ||
      (leftTab === "gwent" && gwentResult._tag === "Initial") ||
      (leftTab === "bestiary" && monsters.index === undefined && !monsters.failed),
  );
  const pendingTab = displayedTab !== leftTab || tabPending ? leftTab : undefined;
  const guideText =
    guide?.body === undefined ? undefined : SeoArticle === undefined ? null : (
      <SeoArticle
        body={guide.body}
        headingLevel={2}
        plain
        onFollow={(href, opener) => {
          const address = parseEntityPath(href, site);
          if (address === undefined) return false;
          showEntry(entityKey(address.type, address.slug), opener);
          return true;
        }}
      />
    );
  const entities = useEntityKeys(
    "bestiary",
    BestiaryBrowser !== undefined ||
      bestiaryShown ||
      monsterId !== undefined ||
      search.entity !== undefined,
  );
  const openEntry =
    entities === undefined
      ? undefined
      : (monster: BestiaryId, opener: HTMLElement) => {
          const entity = entities.byId.get(monster);
          if (entity !== undefined) showEntry(entity, opener);
        };
  const allMapPins = withCatalogPins(
    withoutPairedPlayers(features ?? EMPTY_PINS, gwent, catalog.merchants, filters),
  )(catalog.pins);
  const mapPins = saveKnows === undefined ? allMapPins : allMapPins.filter(saveKnows.pin);
  const pinById = (id: string | undefined): Feature | undefined =>
    id === undefined
      ? undefined
      : (pinsById(allMapPins).get(id) ??
        pinsById(catalog.extraContainers).get(id) ??
        pinsById(catalog.herbPins).get(id) ??
        pinsById(catalog.selectionPins).get(id) ??
        pinsById(monsters.pins).get(id) ??
        pinsById(monsters.selectionPins).get(id) ??
        pinsById(sourcePins).get(id));
  const journalShown = desktop
    ? desktopPanelOpen && panelTab === "quests"
    : shownTab === "quests" && raised;
  // Once the user moves the sheet, closing the card leaves it where they put it.
  const moveSheet = (next: SnapPoint) => {
    setSnap(next);
    setLowerOnClose(false);
  };
  const showPanel = (tab: LeftTab) => {
    setCardFront(false);
    setPanelTab(tab);
    moveSheet(snap === PEEK ? HALF : snap);
  };
  const focusTab = () =>
    panelTabs.current
      ?.querySelector<HTMLElement>(
        '[role="tab"][aria-expanded], [role="tab"][aria-selected="true"]',
      )
      ?.focus({ preventScroll: true });
  const activeTab = !desktop && shownTab === "card" ? "card" : displayedTab;
  useLayoutEffect(() => {
    if (pendingTab === undefined && panelTabs.current?.contains(document.activeElement)) focusTab();
  }, [activeTab, pendingTab]);
  // A press of the open tab closes the panel, as the Filters toggle did (docs/ui.md 9.2).
  const chooseLeft = (tab: LeftTab) => {
    if (panelOpen && leftTab === tab) {
      if (leftPanelBox.current?.contains(document.activeElement)) focusTab();
      setPanelOpen(false);
      return;
    }
    setPanelTab(tab);
    setPanelOpen(true);
  };
  const showJournal = () => {
    if (desktop) {
      setPanelTab("quests");
      setPanelOpen(true);
    } else showPanel("quests");
  };
  // A second press lowers the sheet; beside the map, where nothing lowers, it shows the other tab.
  const togglePanel = (tab: "quests" | "filters") => {
    if (shownTab !== tab || !raised) showPanel(tab);
    else if (layout === "sheet") moveSheet(PEEK);
    else showPanel(tab === "quests" ? "filters" : "quests");
  };
  const selectStart = (start: QuestId, floor?: FloorId) => {
    if (start !== search.quest) {
      const choice =
        floor === undefined
          ? indoor.leaving
          : {
              patch: { floor },
              state: indoor.byChoosing(index === undefined ? undefined : findPlan(index, floor)),
            };
      setSearch(
        { start, ...choice.patch },
        {
          replace: start === search.start,
          state: { focusedObjective: undefined, startFloor: floor ?? null, ...choice.state },
        },
      );
      return;
    }
    setSearch(
      { sel: undefined, start: undefined, ...CLOSED_VIEW, ...indoor.leaving.patch },
      { replace: true, state: { focusedObjective: undefined, ...indoor.leaving.state } },
    );
    showJournal();
    if (QuestPanel === undefined) {
      focusQuest.current = start;
      return;
    }
    // After the journal has opened and laid out its detail.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        journalPanel.current?.querySelector<HTMLElement>("[data-quest-title]")?.focus(),
      ),
    );
  };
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
  const preferScene = useAtomValue(sceneAtom);
  // Restore only on arrival. Back, opening a house and a failed load can all leave 3D here.
  const restoreScene = useEffectEvent(() => {
    if (
      preferScene &&
      !arrival.camera &&
      arrival.floor === undefined &&
      readScene().tilt === undefined
    )
      setSearch(sceneSearch(DEFAULT_VIEW), { replace: true });
  });
  useEffect(() => {
    if (listed?.scene !== undefined) restoreScene();
  }, [listed?.scene]);
  const name = useRegionName(id) ?? id;
  const quest = quests?.quests.find(({ id }) => id === search.quest);
  const questTitle = (shown: Quest | undefined) => {
    const raw = textOf(strings, shown?.titleStringId);
    return raw === undefined ? undefined : plainGameText(raw);
  };
  usePageTitle(
    [selectedLabel ?? questTitle(startQuest), questTitle(quest), name],
    guide?.head.title,
    search.entity === undefined,
  );
  // The closer building zoom also draws caves while the interiors index is still loading.
  const floorZoom = (floor: FloorId | undefined): number => {
    if (floor === undefined) return PIN_ZOOM;
    const plan = index === undefined ? undefined : findPlan(index, floor);
    return Math.min(
      PIN_ZOOM,
      plan === undefined || isBuilding(plan) ? BUILDING_MAX_RESOLUTION : CAVE_MAX_RESOLUTION,
    );
  };
  // A link without a camera opens on its pin; with no stored view either, a region whose pins
  // gather in a small part of it opens on them (docs/ui.md section 6.20).
  const opening = useRef<
    | {
        readonly sel: string | undefined;
        readonly start: QuestId | undefined;
        readonly pins: boolean;
        view?: string;
        moved?: boolean;
      }
    | undefined
  >(
    hasCamera
      ? undefined
      : { sel: search.sel, start: search.start, pins: !viewStored && search.floor === undefined },
  );
  // Set once the view moved before the link's pin resolved: the pin then pulls the view no more.
  const openingLeft = useRef(false);
  // Only a gesture or a fly leaves the link's pin. A resize's constraints move the view as well,
  // and the first move OpenLayers reports changes nothing.
  useEffect(() => {
    if (map === undefined) return;
    let resized = false;
    const sized = () => {
      resized = true;
    };
    const started = () => {
      const wanted = opening.current;
      if (wanted?.view === undefined) return;
      const view = map.getView();
      const moving = view.getAnimating() || view.getInteracting();
      if (moving || (!resized && JSON.stringify(cameraOfView(view)) !== wanted.view))
        wanted.moved = true;
    };
    const rendered = () => {
      resized = false;
    };
    map.on("change:size", sized);
    map.on("movestart", started);
    map.on("postrender", rendered);
    return () => {
      map.un("change:size", sized);
      map.un("movestart", started);
      map.un("postrender", rendered);
    };
  }, [map]);
  const openView = useEffectEvent((ready: OlMap) => {
    const wanted = opening.current;
    if (wanted === undefined || region === undefined) return;
    if (wanted.sel !== undefined || wanted.start !== undefined) {
      // A pin that resolves late (a container file) moves the view only while nothing else has:
      // once the player pans or another fly lands, the link's pin no longer pulls it.
      if (wanted.view === undefined) {
        const view = ready.getView();
        wanted.view = JSON.stringify(cameraOfView(view));
        // A gesture or fly under way began before its `movestart` could count.
        if (view.getAnimating() || view.getInteracting()) wanted.moved = true;
      }
      // Another choice since, even one that moved nothing, replaces the link's pin.
      if (wanted.moved === true || wanted.sel !== search.sel || wanted.start !== search.start) {
        opening.current = undefined;
        openingLeft.current = true;
        return;
      }
      const pin = pinById(wanted.sel);
      const target = pin ?? startMarker;
      if (target === undefined) return;
      opening.current = undefined;
      const entrance =
        pin === undefined || index === undefined ? undefined : entranceFloors(index).get(pin.id);
      showOpen(ready, target.position, floorZoom(target.floorId ?? entrance), false);
      if (target.floorId !== undefined && search.floor === undefined) {
        setSearch({ floor: target.floorId }, { replace: true, state: { floorBy: "selection" } });
      }
      return;
    }
    if (features === undefined) return;
    opening.current = undefined;
    if (!wanted.pins || features.length === 0) return;
    const pins = boundingExtent(features.map(({ position }) => [position.x, position.y]));
    const { minX, minY, maxX, maxY } = region.manifest.bounds;
    const [west = 0, south = 0, east = 0, north = 0] = pins;
    if (east - west >= (maxX - minX) / 2 || north - south >= (maxY - minY) / 2) return;
    fitOpen(ready, pins, (fit) => levelAtLeast(ready, Math.max(fit, PIN_ZOOM)), { animate: false });
  });
  useEffect(() => {
    if (map !== undefined) openView(map);
  }, [
    map,
    region,
    features,
    search.sel,
    search.start,
    startMarker,
    catalog.pins,
    catalog.extraContainers,
    catalog.herbPins,
    catalog.selectionPins,
    monsters.pins,
    monsters.selectionPins,
    sourcePins,
  ]);

  // Later panel changes move only pins that were in the open map (docs/ui.md section 9.5).
  const kept = pinById(search.sel)?.position;
  const keptX = kept?.x;
  const keptY = kept?.y;
  const panelKey = [
    layout,
    panelOpen,
    panelTab,
    snap,
    shownTab,
    search.item,
    itemNames?.join(","),
    monsterId,
  ].join(" ");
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
    if (seen === undefined && (floorLink || openingLeft.current)) return;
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

  // A link with a camera keeps it instead of fitting its pins (docs/ui.md sections 6.22 and 6.29).
  const fitSources = () => {
    if (map === undefined || sourcePins.length === 0) return;
    const extent = boundingExtent(sourcePins.map(({ position }) => [position.x, position.y]));
    fitOpen(
      map,
      extent,
      (fit) => levelAtLeast(map, Math.max(fit, PIN_ZOOM)),
      region === undefined ? {} : { artwork: layerExtent(region.manifest) },
    );
  };
  const viewKey = monsterId ?? itemName ?? (itemNames && `set:${itemNames.join(",")}`);
  // Back and Forward already carry the camera. Only a fresh choice or a camera-less link asks to fit.
  const pendingFit = useRef(hasCamera || linkedPin ? undefined : viewKey);
  useEffect(() => {
    if (viewKey === undefined || focusView.current !== viewKey || !viewPanelBox?.isConnected)
      return;
    focusView.current = undefined;
    if (!(document.activeElement instanceof HTMLInputElement))
      viewPanelBox.focus({ preventScroll: true });
  }, [viewKey, viewPanelBox]);
  useEffect(() => {
    if (
      QuestPanel === undefined ||
      search.quest === undefined ||
      focusQuest.current !== search.quest
    )
      return;
    focusQuest.current = undefined;
    if (!(document.activeElement instanceof HTMLInputElement))
      journalPanel.current?.querySelector<HTMLElement>("[data-quest-title]")?.focus();
  }, [search.quest, QuestPanel]);
  const readyToFit = (listSelected && !selectedSet) || viewPanelBox?.isConnected;
  const fitArrivedSources = useEffectEvent((key: string) => {
    if (key === viewKey && readyToFit) fitSources();
  });
  useEffect(() => {
    if (viewKey === undefined || pendingFit.current !== viewKey) {
      pendingFit.current = undefined;
      return;
    }
    if (!sourceReady || !readyToFit || map === undefined || mapRegion.current !== id) return;
    pendingFit.current = undefined;
    afterLayout(() => fitArrivedSources(viewKey));
  }, [viewKey, sourceReady, readyToFit, map, id]);

  if (region === undefined) {
    if (!isSettledFailure(result)) {
      return <RegionShell id={id} />;
    }
    // A listed manifest that returns 404 is treated as a failed load.
    const notFound = failureOf(result)?._tag === "ManifestNotListedError";
    return (
      <div className={STATE}>
        <MessagePanel>
          <h2>{notFound ? t("region.notFound") : t("region.loadFailed")}</h2>
          {notFound ? <Button render={<Link to="/" />}>{t("nav.home")}</Button> : null}
        </MessagePanel>
      </div>
    );
  }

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
  const shortcutKeys =
    focusedRow === undefined || shortcutKey === undefined
      ? [shortcutKey]
      : focusedRow.ids.map(objectiveProgressKey);
  const tracking = !journalShown && quest !== undefined;
  const drawnMarkers =
    quests === undefined
      ? []
      : mapMarkers(
          quests.quests,
          search.quest,
          spoilers,
          filters.hiddenQuestTypes ?? [],
          objectiveDone,
        ).flatMap((marker) => {
          const key =
            marker.source === "start"
              ? questProgressKey(marker.quest)
              : objectiveProgressKey(marker.source);
          const marked = found(progress, key);
          if (marker.source === "start" && saveKnows?.quest(marker.quest) === false) return [];
          return marked &&
            filters.hideFound === true &&
            !(focusedRow?.ids.some((id) => id === marker.source) ?? false)
            ? []
            : [{ ...marker, found: marked }];
        });
  // Hidden tabs stay mounted (docs/ui.md 9.2), but the Items code loads on the tab's first visit.
  const itemsShown = tabsOpen && leftTab === "items";
  const filtersShown = tabsOpen && displayedTab === "filters";
  // The legend's summary counts everything drawn: pins, catalogue layers and quest marks.
  const shownPin = (pin: Feature, pinFilters: Filters) =>
    isVisible(pin, pinFilters) &&
    !(filters.hideFound === true && found(progress, featureKey(pin.id)));
  const markerLevels = { levelOf: (floor: FloorId) => indoorAt(index, floor), quest: search.quest };
  const drawnOn = (shown: ReadonlyMap<InteriorId, number>) => ({
    visible:
      mapPins.filter((pin) => shownPin(pin, filters)).length +
      catalog.herbPins.length +
      catalog.extraContainers.filter((pin) =>
        shownPin(pin, ownSwitchFilters(filters.hiddenExpansions)),
      ).length +
      monsters.pins.filter((pin) => shownPin(pin, ownSwitchFilters(filters.hiddenExpansions)))
        .length +
      markersOnLevels(drawnMarkers, markerLevels.levelOf, shown, search.quest).length,
    total:
      allMapPins.length +
      catalog.herbPins.length +
      catalog.extraContainers.length +
      monsters.pins.length +
      (quests === undefined ? 0 : mapMarkers(quests.quests, search.quest, spoilers, []).length),
  });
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
      {
        quest,
        sel: undefined,
        start: undefined,
        floor: undefined,
        entity: undefined,
        ...CLOSED_VIEW,
      },
      {
        replace: search.entity !== undefined,
        state: { focusedObjective: undefined, ...indoor.leaving.state },
      },
    );
    if (quest !== undefined) fitToQuest(quest);
  };
  const closeQuest = () => {
    if (journalPanel.current?.contains(document.activeElement)) focusTab();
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
    const res = map?.getView().getResolution() ?? readCamera()?.res;
    // The fly starts once the URL holds the camera: the map applies a camera from the URL, and one
    // that arrived during the fly would stop it.
    void writeSearch(
      {
        x,
        y,
        res: res === undefined ? undefined : Math.min(res, QUEST_CLOSEST_RESOLUTION),
        sel,
        floor: undefined,
      },
      { state: { focusedObjective, ...indoor.leaving.state } },
    ).then(() => {
      if (map !== undefined) afterLayout(() => showInOpen(map, [x, y]));
    });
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
  const pinFloor =
    selected?.floorId ??
    plant?.floorId ??
    spawn?.floorId ??
    catalog.vendor?.phase.interior?.floorId ??
    (containerFloor === undefined
      ? containerFloorRow?.floorId
      : catalog.container?.file.floors[containerFloor]?.floor);
  const selectedFloor = (selected === undefined ? undefined : floors.get(selected.id)) ?? pinFloor;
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
  const insideOn = (shown: ReadonlyMap<InteriorId, number>) =>
    selectedPlan !== undefined &&
    selectedFloor !== undefined &&
    chosenPlan?.id === selectedPlan.id &&
    shown.get(selectedPlan.id) === nearestLevel(selectedPlan, selectedFloor);
  const selectPin = (feature: Pick<Feature, "id" | "position" | "floorId">, move = true) => {
    const { patch, state } = indoor.choosing(feature);
    setSearch(
      { sel: feature.id, ...patch },
      // A new selection is a history entry Back undoes (docs/ui.md section 6.12).
      { replace: feature.id === search.sel, state: { focusedObjective: undefined, ...state } },
    );
    if (move && map !== undefined) {
      const { x, y } = feature.position;
      afterLayout(() => showInOpen(map, [x, y]));
    }
  };
  // Lowered first, so the fly fits the plan into the map the sheet leaves open (docs/ui.md 6.17).
  const goInsideSelected = (floor: FloorId) => {
    if (layout === "sheet") moveSheet(PEEK);
    indoor.goInside(floor);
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
  // The focused map zooms with its own keys.
  const zoomFromKeys = (delta: 1 | -1) => {
    if (map !== undefined && document.activeElement !== map.getTargetElement())
      zoomBy(map.getView(), delta);
  };
  const focusSearch = () => {
    if (searchField.current !== null) searchField.current.focus();
    else {
      wantSearchFocus.current = true;
      if (!desktop) setSearchOpen(true);
    }
  };
  const toggleQuests = () => {
    // The view hides the tabs: Q clears the view so the quests can show.
    if (viewOpen) {
      closeView();
      showJournal();
    } else if (desktop) chooseLeft("quests");
    else togglePanel("quests");
  };
  // From 64 rem F opens or closes the left panel on its Filters tab, as Q does the journal.
  const toggleFilters = () => {
    if (!desktop) togglePanel("filters");
    else if (viewOpen) {
      closeView();
      setPanelTab("filters");
      setPanelOpen(true);
    } else chooseLeft("filters");
  };
  const showHelp = () => {
    const focused = document.activeElement;
    setHelpReturnFocus(
      focused instanceof HTMLElement && focused !== document.body ? focused : undefined,
    );
    setHelpOpen(true);
  };
  const clearSelection = () => {
    if (cardBoxRef.current?.contains(document.activeElement))
      map?.getTargetElement()?.focus({ preventScroll: true });
    setSearch(
      { sel: undefined, start: undefined, ...indoor.leaving.patch },
      { replace: true, state: { focusedObjective: undefined, ...indoor.leaving.state } },
    );
  };
  // Opening an item is a choice Back undoes; closing it clears, as clearing a selection does.
  const clearListed = () => {
    if (selectedSet) pendingFit.current = `set:${selectedSet.join(",")}`;
    setSearch(
      { item: undefined, items: selectedSet && itemsParam(selectedSet) },
      {
        replace: true,
        state: { listedItem: undefined, listedSet: undefined, listedEquipped: undefined },
      },
    );
  };
  const openItem = (
    name: StringId,
    origin: "search" | "list" | "equipped" | "set" | "view" = "view",
  ) => {
    const fromSearch = origin === "search";
    const select = origin === "list" || origin === "equipped" || origin === "set";
    if (
      select &&
      listSelected &&
      name === itemName &&
      (origin === "set") === !!selectedSet &&
      (origin === "equipped") === equippedSelected
    ) {
      clearListed();
      return;
    }
    if (origin === "view" && (listSelected || name !== itemName)) focusView.current = name;
    // The same item again keeps its key, so the fit runs here.
    if (name === itemName) afterLayout(fitSources);
    else pendingFit.current = name;
    setSearch(
      {
        item: itemParam(name),
        entity: undefined,
        items: undefined,
        monster: undefined,
        ...(fromSearch ? { sel: undefined, start: undefined, floor: undefined } : {}),
      },
      {
        replace: search.entity !== undefined || (name === itemName && !listSelected),
        state: {
          listedItem: select ? name : undefined,
          listedSet: origin === "set" ? itemNames : undefined,
          listedEquipped: origin === "equipped",
          focusedObjective: undefined,
          ...(fromSearch ? indoor.leaving.state : {}),
        },
      },
    );
  };
  const openItems = (names: ReadonlyArray<StringId>) => {
    if (!selectedSet && names.join(",") === itemNames?.join(",")) afterLayout(fitSources);
    else {
      pendingFit.current = `set:${names.join(",")}`;
      focusView.current = pendingFit.current;
    }
    setSearch(
      { item: undefined, items: itemsParam(names), monster: undefined },
      { replace: names.join(",") === itemNames?.join(","), state: { focusedObjective: undefined } },
    );
  };
  const openMonster = (entry: BestiaryId, clearPlace = false) => {
    if (layout === "sheet") moveSheet(PEEK);
    if (entry === monsterId) {
      viewPanelBox?.focus({ preventScroll: true });
      afterLayout(fitSources);
    } else {
      focusView.current = entry;
      pendingFit.current = entry;
    }
    setSearch(
      {
        monster: entry,
        entity: undefined,
        item: undefined,
        items: undefined,
        ...(clearPlace ? { sel: undefined, start: undefined, floor: undefined } : {}),
      },
      {
        replace: search.entity !== undefined || entry === monsterId,
        state: { focusedObjective: undefined, ...(clearPlace ? indoor.leaving.state : {}) },
      },
    );
  };
  const closeView = () => setSearch(CLOSED_VIEW, { replace: true });
  const clearView = () => {
    closeView();
    requestAnimationFrame(() => {
      if (
        document.activeElement === document.body ||
        viewPanelBox?.contains(document.activeElement)
      )
        focusTab();
    });
  };
  // The same selection, list open, in another region: a choice Back undoes.
  const showListedIn = (other: RegionId) =>
    void navigate({
      to: "/$region",
      params: { region: other },
      search: parseRegionSearch({ item: search.item }),
      state: (prev) => ({
        ...prev,
        atlasRegion: {
          listedItem: itemName,
          listedSet: selectedSet,
          listedEquipped: equippedSelected,
        },
      }),
    });
  const rowPlace = {
    region: id,
    learned: learnedNames,
    onRegion: showListedIn,
    onArrival: (button: HTMLButtonElement) => {
      if (!itemName || arrivingRow.current !== itemName) return;
      arrivingRow.current = undefined;
      if (document.activeElement !== document.body) return;
      if (!selectedSet && layout === "sheet" && snap === PEEK) focusTab();
      else button.focus();
    },
  };
  const showItemIn = (other: RegionId) =>
    void navigate({
      to: "/$region",
      params: { region: other },
      search: parseRegionSearch(
        itemNames ? { items: itemsParam(itemNames) } : { item: search.item },
      ),
    });
  const onStepPin = (direction: 1 | -1) => {
    if (map === undefined) return;
    const current =
      search.sel ?? (search.start === undefined ? undefined : `start:${search.start}`);
    const result = stepPin(map, coveredBoxes(map), search.quest, current, direction);
    if (result === undefined) return;
    const { stop, index: next, total } = result;
    const counts = {
      current: formatNumber(next + 1, i18n.language),
      total: formatNumber(total, i18n.language),
    };
    if ("start" in stop) {
      selectStart(stop.start, stop.floor);
      const title = questTitle(quests?.quests.find(({ id }) => id === stop.start));
      setPinStatus(t("map.startStatus", { name: title ?? stop.start, ...counts }));
      return;
    }
    const { pin } = stop;
    selectPin(pin, false);
    const name = featureLabel(pin, strings, legend);
    const atFloor = indoorAt(index, pin.floorId);
    setPinStatus(
      t("map.pinStatus", {
        name:
          atFloor === undefined
            ? name
            : t("map.pinWithLevel", { name, level: levelWords(t, atFloor, i18n.resolvedLanguage) }),
        ...counts,
      }),
    );
  };
  const dialogOpen = helpOpen || progressOpen || search.entity !== undefined;
  let close: (() => void) | undefined;
  if (!dialogOpen) {
    if (search.sel !== undefined || startQuest !== undefined) close = clearSelection;
    else if (listSelected) close = clearListed;
    else if (viewOpen)
      close = () => {
        if (viewPanelBox?.contains(document.activeElement)) clearView();
        else closeView();
      };
    else if (search.quest !== undefined) close = closeQuest;
    else if (layout === "sheet" && snap !== PEEK) close = () => moveSheet(PEEK);
  }

  const searchBox =
    desktop || searchOpen ? (
      <Suspense fallback={<div className="h-12.5 w3-frame-input w3-sel-map" />}>
        <LazySearchBox
          region={id}
          onItem={(name) => openItem(name, "search")}
          onMonster={(entry) => openMonster(entry, true)}
          ref={attachSearchField}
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
              const point = catalog.selectHerb(spot.item);
              if (point !== undefined) {
                const { floorId, ...place } = point;
                if (floorId === undefined) selectPin(place);
                else indoor.goInside(floorId, place.id);
              } else if (spot.floor !== undefined) {
                indoor.goInside(spot.floor, spot.sel);
              } else {
                setSearch({ sel: spot.sel });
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
      </Suspense>
    ) : null;
  const journal =
    quests === undefined || QuestPanel === undefined ? null : (
      <QuestPanel
        quests={quests}
        strings={strings}
        interiors={interiors}
        selected={search.quest}
        onSelect={(quest, region) => {
          if (quest === undefined) {
            closeQuest();
            return;
          }
          if (region === undefined || region === id) focusQuest.current = quest;
          selectQuest(quest, region);
        }}
        onFocus={focusObjective}
        onCopyLink={(opener) => copyLink.copy({ quest: search.quest }, opener)}
        progressShortcut={
          shortcutKey === selectedKey || shortcutKey === startKey ? undefined : progressShortcut
        }
        focusedObjective={focusedObjective?.id}
      />
    );
  const tracker = tracking ? (
    <Suspense fallback={null}>
      <LazyQuestTracker
        quest={quest}
        strings={strings}
        interiors={interiors}
        revealed={revealed}
        highlighted={historyState?.focusedObjective}
        onFocus={focusObjective}
        onShowAll={viewOpen ? toggleQuests : showJournal}
      />
    </Suspense>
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
  // Mount the legend rows in the map-ready transition, after OpenLayers sizes its target.
  const filterPanel =
    FiltersTab === undefined ? null : (
      <FiltersTab
        region={id}
        features={features ?? EMPTY_PINS}
        filters={filters}
        progress={progress}
        progressAliases={catalog.progressAliases}
        legend={legend}
        strings={strings}
        art={art}
        quests={quests}
        catalog={catalog.filterState}
        monsters={monsters}
        onResetCatalog={catalog.reset}
        onHideCatalog={catalog.hide}
        onOpenProgress={() => setProgressOpen(true)}
        {...(filtersShown ? { drawnFor: drawnOn } : {})}
      />
    );
  const chosenCard =
    listSelected && !selectedSet && gwent?.cards.some((card) => card.nameStringId === itemName)
      ? itemName
      : undefined;
  const checklist =
    GwentChecklist === undefined ? null : (
      <GwentChecklist
        gwent={gwent}
        failed={isSettledFailure(gwentResult)}
        strings={strings}
        chosen={chosenCard}
        onMissing={gwentShown ? clearListed : undefined}
        // Selected in place, as an Items row is: the tab stays and the map shows its places (6.23).
        onChoose={(name) => openItem(name, "list")}
      />
    );
  const cardKinds = itemView === undefined ? [] : itemView.placeKinds(itemFound, search.sel, gwent);
  const setGiven =
    itemView === undefined
      ? []
      : itemView
          .givenAt(listedCraft ?? shownSet, search.sel)
          .filter((thing) => !selectedSet || listedCraft !== undefined || thing.name === itemName);
  const browser = (shown: boolean) =>
    ItemBrowser === undefined ? (
      shown ? (
        <p role="status" className="w3-wait p-2.5 text-w3-body w3-type-body">
          {t("items.browse.loading")}
        </p>
      ) : null
    ) : (
      <RowPlace value={listSelected ? rowPlace : undefined}>
        <ItemBrowser
          besideView={!desktop && viewOpen}
          shown={shown}
          strings={strings}
          regions={successOf(entry)?.regions ?? []}
          chosen={
            !selectedSet && (listSelected || itemFound?.kind !== "card") ? itemName : undefined
          }
          equippedSelected={equippedSelected}
          onMissing={
            listSelected && !selectedSet && chosenCard === undefined && shown
              ? clearListed
              : undefined
          }
          onChoose={(name, equipped) => openItem(name, equipped ? "equipped" : "list")}
          onOpenItem={(name) => {
            if (layout === "sheet") moveSheet(PEEK);
            openItem(name);
          }}
          onShowOnMap={(names) => {
            if (layout === "sheet") moveSheet(PEEK);
            openItems(names);
          }}
        />
      </RowPlace>
    );
  const loadingItem = (
    <p
      role="status"
      className={`${layout === "side" ? "" : PANEL_GLASS} p-w3-inset text-w3-body w3-type-body`}
    >
      {t("items.loading")}
    </p>
  );
  const bestiary =
    BestiaryBrowser === undefined ? (
      bestiaryShown ? (
        <p role="status" className="w3-wait p-2.5 text-w3-body">
          {t("monster.browse.loading")}
        </p>
      ) : null
    ) : (
      <BestiaryBrowser
        shown={bestiaryShown}
        index={monsters.index}
        failed={monsters.failed}
        strings={strings}
        regions={successOf(entry)?.regions ?? []}
        onEntry={openEntry}
        onChoose={(entry) => openMonster(entry, true)}
      />
    );
  const sourcePanel = (className: string) =>
    monsterId !== undefined ? (
      <OpenQuest value={questOpener}>
        <Suspense fallback={loadingItem}>
          <LazyMonsterView
            key={monsterId}
            ref={setViewPanelBox}
            id={monsterId}
            index={monsters.index}
            failed={monsters.failed}
            region={id}
            regions={successOf(entry)?.regions ?? []}
            strings={strings}
            localLevel={monsters.viewLevel}
            onEntry={openEntry}
            onFit={monsterPins.length === 0 ? undefined : fitSources}
            onCopy={(opener) => copyLink.copy({ monster: monsterId }, opener)}
            onClose={clearView}
            embedded={layout === "side"}
            className={className}
          />
        </Suspense>
      </OpenQuest>
    ) : itemNames !== undefined ? (
      <Suspense fallback={loadingItem}>
        <RowPlace value={rowPlace}>
          <LazyItemSetPanel
            embedded={layout === "side"}
            ref={setViewPanelBox}
            names={itemNames}
            chosen={itemName}
            onChoose={(name) => openItem(name, "set")}
            state={setState}
            region={id}
            regions={successOf(entry)?.regions ?? []}
            strings={strings}
            onFit={selectedSet ? clearListed : itemPins.length === 0 ? undefined : fitSources}
            onOpenItem={(name) => openItem(name)}
            onRegion={showItemIn}
            onClose={clearView}
            onCopyLink={(opener) => copyLink.copy({ items: itemsParam(itemNames) }, opener)}
            className={className}
          />
        </RowPlace>
      </Suspense>
    ) : itemName === undefined || listSelected ? null : (
      <OpenQuest value={questOpener}>
        <Suspense fallback={loadingItem}>
          <LazyItemSourcesView
            embedded={layout === "side"}
            ref={setViewPanelBox}
            name={itemName}
            state={itemState}
            region={id}
            regions={successOf(entry)?.regions ?? []}
            strings={strings}
            needCatalog={
              itemName !== undefined &&
              searchFile !== undefined &&
              itemView !== undefined &&
              itemFound === undefined
            }
            loot={itemLoot}
            onFit={itemPins.length === 0 ? undefined : fitSources}
            onOpenItem={(name) => openItem(name)}
            onRegion={showItemIn}
            onClose={clearView}
            onCopyLink={(opener) => copyLink.copy({ item: search.item }, opener)}
            className={className}
          />
        </Suspense>
      </OpenQuest>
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
          className={buttonVariants({ variant: "corner", className: "pointer-coarse:hidden" })}
          aria-label={t("shortcuts.open")}
          aria-keyshortcuts={ariaKeys(["help"])}
          title={shortcutTooltip(t("shortcuts.open"), "?")}
        >
          <KeyboardIcon aria-hidden="true" className="size-4" />
        </DialogTrigger>
      }
    />
  );
  const guardians =
    selected?.pinType === "BossAndTreasure"
      ? (monsters.file?.spawns.filter((spawn) => spawn.guards?.includes(selected.id)) ?? [])
      : [];
  const hasDetails =
    vendor !== undefined || catalog.wantsContainer || plant !== undefined || guardians.length > 0;
  const otherDetails =
    !hasDetails && cardKinds.length === 0 && setGiven.length === 0 ? null : (
      <>
        {setGiven.length === 0 ? null : (
          <Suspense fallback={null}>
            <LazySetItemsNote given={setGiven} strings={strings} file={searchFile} />
          </Suspense>
        )}
        {cardKinds.length === 0 || itemName === undefined ? null : (
          <Suspense fallback={null}>
            <LazyChosenCardNote
              kinds={cardKinds}
              card={namedItemText(strings, itemName) ?? t("items.unnamed")}
            />
          </Suspense>
        )}
        {!hasDetails ? null : (
          <div data-details className="mt-4 grid gap-w3-block px-3.5 text-w3-body w3-type-counter">
            {herbOwned && setGiven.length === 0 ? (
              <p className="text-w3-quest">{t("items.inYourSave", { owned: herbOwned })}</p>
            ) : null}
            <Suspense fallback={null}>
              {guardians.length === 0 || monsters.index === undefined ? null : (
                <LazyTreasureGuardians
                  spawns={guardians}
                  index={monsters.index}
                  strings={strings}
                  onSelect={(linked) => selectPin(linked)}
                />
              )}
              {vendor === undefined ? null : (
                <LazyMerchantDetails
                  merchant={vendor}
                  phaseNumber={catalog.vendor?.index ?? 0}
                  kind={merchantKindName(vendor.pinType, catalog.merchants, strings)}
                  merchants={catalog.merchants}
                  strings={strings}
                  onPosition={selectMerchant}
                />
              )}
              {!catalog.wantsContainer ? null : (
                <LazyContainerContents
                  details={catalog.container}
                  loot={catalog.loot}
                  strings={strings}
                  failed={catalog.failed}
                />
              )}
            </Suspense>
          </div>
        )}
      </>
    );
  const nestSpawns = monsters.nestSpawns(selected?.id);
  const monsterDetails =
    monsters.index === undefined ? null : spawn !== undefined ? (
      <Suspense fallback={null}>
        <LazyMonsterCard
          spawn={spawn}
          index={monsters.index}
          strings={strings}
          known={knownBestiary}
          unlocked={saveBestiary?.unlocked}
          playerLevel={saveBestiary?.playerLevel}
          onShowAll={openMonster}
        />
      </Suspense>
    ) : nestSpawns.length === 0 ? null : (
      <Suspense fallback={null}>
        <LazyNestMonsters
          spawns={nestSpawns}
          index={monsters.index}
          strings={strings}
          onSelect={(linked) => selectPin(linked)}
        />
      </Suspense>
    );
  const featureCard =
    selectedLabel === undefined && !pinPending ? null : (
      <OpenQuest value={questOpener}>
        <Suspense fallback={null}>
          <WithShownLevels>
            {(shown) => (
              <LazyFeatureCard
                title={title ?? selectedLabel ?? t("feature.card")}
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
                floating={desktop}
                onSelectPlace={(place) =>
                  setSearch(
                    { sel: place },
                    { replace: true, state: { focusedObjective: undefined } },
                  )
                }
                merchant={vendor === undefined ? undefined : { id: vendor.id, region: id }}
                guideTitle={guideTitle}
                progressKey={selectedKey}
                progressShortcut={shortcutKey === selectedKey ? progressShortcut : undefined}
                details={
                  <>
                    {pinPending ? (
                      <p role="status" className="w3-wait p-w3-inset text-w3-body w3-type-counter">
                        {t("loading")}
                      </p>
                    ) : null}
                    {otherDetails}
                    {monsterDetails}
                  </>
                }
                onGoInside={
                  selectedFloor === undefined || insideOn(shown)
                    ? undefined
                    : () => goInsideSelected(selectedFloor)
                }
                onCopyLink={(opener) => copyLink.copy({ sel: search.sel, floor: pinFloor }, opener)}
                onClose={clearSelection}
              />
            )}
          </WithShownLevels>
        </Suspense>
      </OpenQuest>
    );
  const startCard =
    startQuest === undefined || quests === undefined ? null : (
      <Suspense fallback={null}>
        <LazyQuestStartCard
          embedded={!desktop}
          quest={startQuest}
          index={quests}
          strings={strings}
          progressShortcut={shortcutKey === startKey ? progressShortcut : undefined}
          onOpen={() => openQuest(startQuest.id)}
          onClose={clearSelection}
          onCopyLink={(opener) =>
            copyLink.copy({ start: search.start, floor: startMarker?.floorId }, opener)
          }
        />
      </Suspense>
    );

  const desktopTop = (
    <div className={STAGE}>
      <ProgressNotice
        className={`${PART} w3-glass py-1 text-center lg:top-2 lg:left-1/2 lg:max-w-w3-legend-wide lg:-translate-x-1/2 lg:px-2`}
      />
      <div
        data-region-header=""
        data-label-cover=""
        className={`${PART} flex min-w-0 items-start gap-1 lg:top-2.5 lg:left-2.5 lg:w-(--spacing-w3-legend-wide)`}
      >
        <WorldViewLink />
        <RegionSwitcher
          menuAnchor="[data-region-header]"
          current={id}
          name={name}
          regions={successOf(entry)?.regions ?? []}
          strings={strings}
        />
      </div>
      <div
        data-map-cover="left"
        className={`${PART} z-11 lg:top-17 lg:left-2.5 lg:w-(--spacing-w3-legend-wide) lg:[--search-results-max-height:var(--spacing-w3-search-results)]`}
      >
        {searchBox}
      </div>
      {tracker === null && questFailure === null ? null : (
        <div
          ref={setTrackerBox}
          data-map-cover="right"
          className={`${PART} ${TRACKER_WIDTH} flex min-w-0 flex-col items-end gap-2.5 lg:pointer-events-none lg:top-2.5 lg:right-w3-journal-right lg:max-h-[calc(100dvh-var(--spacing-w3-journal-bottom)-var(--spacing-w3-edge-gutter))] lg:*:pointer-events-auto`}
        >
          {tracker === null ? null : (
            <Suspense fallback={null}>
              <LazyTrackerTitle title={t("quests.heading")} />
            </Suspense>
          )}
          {tracker}
          {questFailure}
        </div>
      )}
      {!viewOpen ? null : (
        <div
          data-map-cover="left"
          className={`${PART} lg:top-32 lg:left-2.5 lg:w-(--spacing-w3-legend-wide)`}
        >
          {sourcePanel("max-h-w3-source-desktop overflow-y-auto overscroll-y-contain w3-scroll")}
        </div>
      )}
      {/* While a view shows, its panel takes the tabs' place (docs/ui.md 6.22); hidden
          keeps the tab and its state, inert keeps them from keys and the agent bridge too. */}
      <div ref={leftPanelBox} className={viewOpen ? "hidden" : "contents"} inert={viewOpen}>
        <LeftPanel
          value={displayedTab}
          pending={pendingTab}
          open={desktopPanelOpen}
          onChoose={chooseLeft}
          questKeys={quests === undefined ? undefined : ariaKeys(["quests"])}
          filterKeys={ariaKeys(["filters"])}
          listRef={panelTabs}
          listClassName={`${PART} lg:top-32 lg:left-2.5 lg:w-(--spacing-w3-legend-wide)`}
          panelClassName={`${PART} lg:top-46.5 lg:left-2.5`}
          filters={
            <LeftBox>
              <div
                className={cn(
                  PANEL_SCROLL,
                  (catalog.hasContainers || catalog.hasHerbs || catalog.merchants !== undefined) &&
                    "pb-6",
                )}
              >
                {map === undefined ? null : filterPanel}
              </div>
            </LeftBox>
          }
          quests={
            // The journal draws its own frame; it narrows to the tab row's width.
            <div
              ref={journalPanel}
              className="flex max-h-w3-legend-desktop w-(--spacing-w3-legend-wide) flex-col"
            >
              {journal}
            </div>
          }
          gwent={
            hasGwent ? (
              <LeftBox>
                <div className={PANEL_SCROLL}>{checklist}</div>
              </LeftBox>
            ) : undefined
          }
          items={
            hasItems ? (
              <LeftBox itemFrame>
                <div className="max-h-[inherit] overflow-x-hidden overflow-y-auto overscroll-y-contain p-2 w3-scroll">
                  {browser(itemsShown)}
                </div>
              </LeftBox>
            ) : undefined
          }
          bestiary={
            hasBestiary ? (
              <LeftBox>
                <div className={PANEL_SCROLL}>{bestiary}</div>
              </LeftBox>
            ) : undefined
          }
          guide={
            guideText === undefined ? undefined : (
              <LeftBox>
                <div className={PANEL_SCROLL}>{guideText}</div>
              </LeftBox>
            )
          }
        />
      </div>
    </div>
  );
  const desktopBottom = (
    <div className={STAGE}>
      <div aria-hidden="true" className="absolute inset-0 w3-vignette" />
      {featureCard === null ? null : (
        <div
          key={vendor?.id ?? search.sel}
          ref={setCardBox}
          data-map-cover="bottom"
          className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-h-[calc(100dvh-var(--spacing-w3-card-bottom)-var(--tracker-bottom,--spacing(0))-var(--spacing-w3-edge-gutter))] lg:flex lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-corner-clearance))] lg:flex-col lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
        >
          {featureCard}
        </div>
      )}
      {startCard === null ? null : (
        <div
          key={cardKey}
          ref={setCardBox}
          data-map-cover="bottom"
          className={`${PART} lg:bottom-w3-card-bottom lg:left-(--card-left) lg:max-w-[calc(100%-var(--card-left)-var(--spacing-w3-corner-clearance))] lg:[--card-left:max(calc(50%-var(--spacing-w3-card-anchor)),var(--spacing-w3-left-clearance))]`}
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
        if (open) {
          if (searchField.current !== null) searchField.current.focus();
          else wantSearchFocus.current = true;
        } else {
          wantSearchFocus.current = false;
        }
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
      value={activeTab}
      pending={pendingTab}
      listRef={panelTabs}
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
          <div key={cardKey} ref={setCardBox} className="flex h-full flex-col">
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
      filters={
        <div className="flex flex-col items-start gap-2.5">
          <div className="w-full">{map === undefined ? null : filterPanel}</div>
          <Attribution className="px-1" language={false} />
        </div>
      }
      gwent={hasGwent ? checklist : undefined}
      items={hasItems ? browser(itemsShown) : undefined}
      bestiary={hasBestiary ? bestiary : undefined}
      guide={guideText}
    />
  );
  const phoneBefore =
    layout === "side" ? (
      <aside
        aria-label={t("layout.panels")}
        data-label-cover=""
        className="absolute inset-y-0 left-0 z-20 flex w-w3-side-panel flex-col gap-2.5 w3-frame w3-glass p-2.5"
      >
        {topRow}
        <ProgressNotice />
        {sourcePanel("max-h-[45svh] shrink-0 overflow-y-auto w3-scroll")}
        {panels}
      </aside>
    ) : (
      <div
        data-map-cover="top"
        className="pointer-events-none absolute inset-x-2.5 top-2.5 z-20 flex flex-col gap-2.5 *:pointer-events-auto"
      >
        {topRow}
        <ProgressNotice className="w3-glass p-1 text-center" />
        {sourcePanel(cn("max-h-[35svh] overflow-y-auto w3-scroll", snap === HALF && "mr-13.5"))}
      </div>
    );
  const phoneAfter = (
    <>
      {tracker === null || sheetFull ? null : (
        <div
          data-map-cover="top"
          className="pointer-events-none absolute right-16 z-15 flex w3-phone-tracker flex-col sheet:top-w3-top-row sheet:max-w-[calc(100%-5.25rem)] side:top-2.5 side:max-w-[calc(100%-var(--spacing-w3-side-panel)-5.25rem)]"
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
          <RegionPanelSheet snap={snap} onSnapChange={moveSheet} onEscape={close}>
            {panels}
          </RegionPanelSheet>
        </>
      ) : null}
    </>
  );

  const screen = (
    <div
      className={`${MAP_SCREEN} lg:w3-left-clearance lg:has-[[data-corner-follow]]:[--spacing-w3-journal-bottom:var(--spacing-w3-journal-bottom-follow)] 2xl:[--spacing-w3-legend-wide:--spacing(128)]`}
      style={
        {
          "--sheet-top":
            snap === PEEK ? "var(--spacing-w3-sheet-peek)" : snap === HALF ? "50dvh" : "100dvh",
        } as CSSProperties
      }
    >
      <Button
        className="sr-only not-focus:whitespace-nowrap focus:not-sr-only focus:fixed focus:top-2.5 focus:left-2.5 focus:z-50"
        onClick={() => map?.getTargetElement()?.focus()}
      >
        {t("region.skipToMap")}
      </Button>
      <span role="status" className="sr-only">
        {pinStatus}
      </span>
      <CopyLinkStatus state={copyLink.state} onDismiss={copyLink.dismiss} />
      {progressOpen === undefined ? null : (
        <Suspense fallback={null}>
          <ProgressSettings
            atlas={successOf(entry)}
            open={progressOpen}
            onOpenChange={setProgressOpen}
          />
        </Suspense>
      )}
      <TrackerClearance trackerAtom={trackerBoxAtom} cardAtom={cardBoxAtom} desktop={desktop} />
      <RegionMapShortcuts
        map={map}
        dialogOpen={dialogOpen}
        onStepPin={onStepPin}
        handlers={{
          search: dialogOpen ? undefined : focusSearch,
          searchPalette: dialogOpen ? undefined : focusSearch,
          close,
          filters: dialogOpen ? undefined : toggleFilters,
          zoomIn: dialogOpen ? undefined : () => zoomFromKeys(1),
          zoomOut: dialogOpen ? undefined : () => zoomFromKeys(-1),
          floorDown: dialogOpen ? undefined : indoor.floorDown,
          floorUp: dialogOpen ? undefined : indoor.floorUp,
          help: dialogOpen ? undefined : showHelp,
          quests: dialogOpen || quests === undefined ? undefined : toggleQuests,
          markFound:
            dialogOpen || shortcutKey === undefined || !storage.writable
              ? undefined
              : () => {
                  const keys = shortcutKeys.filter((key) => key !== undefined);
                  // The manual mark is written behind the save, which still decides (docs/ui.md 6.24).
                  if (keys.some(saveDecides)) setPinStatus(t("save.markedByHand"));
                  void editProgress?.({ keys, marked: "toggle" });
                },
        }}
      />
      {desktop ? desktopTop : phoneBefore}
      <div className={MAP_BOX}>
        <CameraMap
          id={id}
          hasScene={listed?.scene !== undefined}
          region={region}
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
              fitOnArrival={
                !arrival.camera &&
                !linkedPin &&
                arrival.floor !== undefined &&
                arrival.floor === search.floor
              }
              selectedFloor={selected?.floorId ?? selectedFloor ?? startMarker?.floorId}
              placeName={planPlaceName}
              panels={panelState}
            />
          )}
          {features === undefined ? null : (
            <FeatureLayer
              features={mapPins}
              stack="map"
              regionPins={features}
              filters={filters}
              selected={mapSelection(search.sel, mapPins, gwent, filters, features)}
              art={art}
              labels={labels}
              placeNames={placeNames}
              indoor={indoor.pins}
            />
          )}
          {catalog.herbPins.length === 0 ? null : (
            <FeatureLayer
              features={catalog.herbPins}
              stack="herbs"
              filters={DEFAULT_FILTERS}
              selected={search.sel}
              art={art}
              labels={catalog.herbLabels}
              indoor={indoor.pins}
              forceGrouping
            />
          )}
          {catalog.extraContainers.length === 0 ? null : (
            <FeatureLayer
              features={catalog.extraContainers}
              stack="containers"
              filters={ownSwitchFilters(filters.hiddenExpansions)}
              selected={search.sel}
              art={art}
              labels={catalog.herbLabels}
              indoor={indoor.pins}
              forceGrouping
            />
          )}
          {monsters.pins.length === 0 ? null : (
            <FeatureLayer
              features={monsters.pins}
              stack="monsters"
              filters={ownSwitchFilters(filters.hiddenExpansions)}
              selected={search.sel}
              art={monsterArt}
              labels={catalog.herbLabels}
              indoor={indoor.pins}
            />
          )}
          {monsters.selectionPins.length === 0 ? null : (
            <FeatureLayer
              features={monsters.selectionPins}
              stack="monsterPick"
              filters={EVERY_PIN}
              selected={search.sel}
              art={monsterArt}
              labels={catalog.herbLabels}
              indoor={indoor.pins}
            />
          )}
          {catalog.selectionPins.length === 0 ? null : (
            <FeatureLayer
              features={catalog.selectionPins}
              stack="catalogPick"
              filters={filters}
              selected={search.sel}
              art={art}
              labels={catalog.herbLabels}
              indoor={indoor.pins}
            />
          )}
          {sourcePins.length === 0 ? null : (
            <FeatureLayer
              key={viewKey}
              features={sourcePins}
              filters={EVERY_PIN}
              selected={search.sel}
              art={monsterId === undefined ? art : monsterViewArt(monsterArt, art)}
              labels={catalog.herbLabels}
              indoor={monsterId === undefined ? indoor.pins : NO_INDOOR}
              forceGrouping
              stack="highlight"
            />
          )}
          {quests === undefined ? null : (
            <ObjectiveLayer
              markers={drawnMarkers}
              levels={markerLevels}
              chosen={startQuest?.id}
              focused={focusedRow?.ids}
            />
          )}
          {activeSave?.player === undefined ? null : (
            <Suspense fallback={null}>
              <LazySaveMapLayers region={id} selected={search.sel} />
            </Suspense>
          )}
          <MapInteractions
            floorOf={(feature) => floors.get(feature)}
            onSelect={(id) => {
              if (id === undefined) {
                clearSelection();
                return;
              }
              const feature = pinById(id);
              if (feature === undefined)
                setSearch(
                  { sel: id, ...indoor.leaving.patch },
                  {
                    replace: id === search.sel,
                    state: { focusedObjective: undefined, ...indoor.leaving.state },
                  },
                );
              else selectPin(feature, false);
            }}
            onSelectStart={selectStart}
            onGoInside={indoor.goInside}
            onEnter={() => {
              if (selectedFloor !== undefined) goInsideSelected(selectedFloor);
            }}
          />
          {listed?.scene === undefined ? null : (
            <SceneMode
              key={id}
              url={atlasUrl(listed.scene)}
              baseUrl={region.baseUrl}
              plan={cutaway}
              level={sceneLevel ?? 0}
              entrance={
                cutaway?.entrances.find(
                  (entry) => entry.level === sceneLevel && entry.featureId === search.sel,
                )?.featureId
              }
              leave={() =>
                setSearch(
                  { floor: undefined, sel: undefined, start: undefined },
                  {
                    state: { hiddenFloor: search.floor, floorBy: undefined, startFloor: undefined },
                  },
                )
              }
            />
          )}
          {/* Below 64 rem the card sits in the panels, which the overview stays clear of anyway. */}
          <OverviewWithCard
            region={region}
            cardAtom={cardBoxAtom}
            art={art}
            shortcuts={helpButton}
            hasScene={listed?.scene !== undefined}
            desktop={desktop}
            sheetFull={sheetFull}
            zoomKeys={{ in: ariaKeys(["zoomIn"]), out: ariaKeys(["zoomOut"]) }}
            // What the map shows without the selection, at the sender's camera (docs/ui.md 6.27).
            onCopyView={(opener) =>
              copyLink.copy(
                {
                  ...(map === undefined ? readCamera() : cameraOfView(map.getView())),
                  ...readScene(),
                  floor:
                    map !== undefined && chosenPlan !== undefined && planInView(map, chosenPlan)
                      ? search.floor
                      : undefined,
                  quest: search.quest,
                  item: search.item,
                  items: search.items,
                  monster: monsterId,
                },
                opener,
              )
            }
          />
        </CameraMap>
      </div>
      {desktop ? desktopBottom : phoneAfter}
    </div>
  );
  return (
    <FeatureProgressAliases value={catalog.progressAliases}>
      <OpenItem value={openItem}>
        <OpenMonster value={openMonster}>{screen}</OpenMonster>
        {search.entity === undefined || map === undefined ? null : (
          <Suspense fallback={null}>
            <OpenQuest value={questOpener}>
              <LazyEntryDialog
                Item={LazyItemDialog}
                Entry={LazyMonsterEntry}
                key={search.entity}
                entity={search.entity}
                region={id}
                regions={successOf(entry)?.regions ?? []}
                strings={strings}
                actions={{
                  opener: entryPushed ? entryOpener : undefined,
                  onMonsterMap: (monster) => openMonster(monster, true),
                  onItemFit: (name) => openItem(name, "search"),
                  onOpenItem: (name) => openItem(name),
                  onRegion: (other, name) =>
                    void navigate({
                      to: "/$region",
                      params: { region: other },
                      search: parseRegionSearch({ item: itemParam(name) }),
                    }),
                  onFollow: (href) => {
                    const address = parseEntityPath(href, site);
                    if (address === undefined) {
                      router.history.push(href);
                      return;
                    }
                    const key = entityKey(address.type, address.slug);
                    rememberEntityRegion(key, id);
                    setSearch({ entity: key });
                  },
                  onClose: closeEntry,
                }}
                onShown={releaseServerEntry}
              />
            </OpenQuest>
          </Suspense>
        )}
      </OpenItem>
    </FeatureProgressAliases>
  );
}

export function preloadOpenPanels(): Promise<unknown> {
  return loadFilters();
}

// Hotkeys load with this route. The home page has none, so the library stays out of the entry.
export function Region(): ReactNode {
  return (
    <ShortcutsProvider>
      <RegionPage />
    </ShortcutsProvider>
  );
}

// The left panel's frame, at the legend's width and height (docs/ui.md section 9.2).
function LeftBox(props: { readonly children: ReactNode; readonly itemFrame?: boolean }): ReactNode {
  return (
    <div
      data-item-frame={props.itemFrame ? "" : undefined}
      className={`${PANEL_GLASS} relative max-h-w3-legend-desktop w-(--spacing-w3-legend-wide) overflow-hidden`}
    >
      {props.children}
    </div>
  );
}
