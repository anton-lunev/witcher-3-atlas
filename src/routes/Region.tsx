import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Option, Schema } from "effect";
import type OlMap from "ol/Map";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui/button.tsx";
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
import { QuestId, type FeatureId, type FloorId, type LayerKind } from "../data/schema.ts";
import { FloorPreview } from "../interiors/FloorPreview.tsx";
import { FootprintLayer } from "../interiors/FootprintLayer.tsx";
import { InteriorDialog } from "../interiors/InteriorDialog.tsx";
import { entranceFloors, findFloor } from "../interiors/model.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { countFeatures } from "../map/filters.ts";
import { LayerSwitch } from "../map/LayerSwitch.tsx";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { moveTo, prefersReducedMotion } from "../map/motion.ts";
import { pinArtAtom } from "../map/pin-art.ts";
import { availableLayers, effectiveLayer, stepLayer } from "../map/region.ts";
import type { PreviewTarget } from "../map/selection.ts";
import { floorMarkers, mapMarkers, type Focus } from "../quests/model.ts";
import { ObjectiveLayer } from "../quests/ObjectiveLayer.tsx";
import { QuestPanel } from "../quests/QuestPanel.tsx";
import { QuestTracker, TrackerTitle } from "../quests/QuestTracker.tsx";
import { MapShortcuts } from "../shortcuts/MapShortcuts.tsx";
import { ShortcutHelp } from "../shortcuts/ShortcutHelp.tsx";
import { useShortcutAria } from "../shortcuts/useShortcutAria.ts";
import { filtersAtom, lastViewAtom, spoilersAtom } from "../state/preferences.ts";
import { cameraOf, useRegionParam, useRegionSearch } from "../state/url.ts";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { FeatureCard } from "../ui/FeatureCard.tsx";
import { MapFilters } from "../ui/MapFilters.tsx";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { RegionName } from "../ui/RegionName.tsx";
import { SearchBox } from "../ui/SearchBox.tsx";

// docs/ui.md sections 9.1 and 9.2. From 64 rem the page is the game's map screen: the map area
// runs from 110 px below the top to 110 px above the bottom, full width (`mcVisibleArea`), and the
// parts sit at their 1080p places on the screen. Below 64 rem it is one column (section 9.4).
const MAP_SCREEN = "lg:fixed lg:inset-x-0 lg:top-[110px] lg:bottom-[110px]";
// The map's own box: 62dvh tall in the column, the whole map area from 64 rem.
const MAP_BOX = "relative h-[62dvh] overflow-hidden lg:absolute lg:inset-0 lg:h-auto";
// From 64 rem, the whole screen (the 1920 x 1080 stage at that size) laid over the map area, so
// that each part is placed by section 9.2's stage numbers as written. The map takes the pointer
// wherever no part is. Below 64 rem a stage layer adds no box, and its parts are items of the
// column. The page's header and footer sit above it (Root).
const STAGE =
  "max-lg:contents lg:pointer-events-none lg:absolute lg:inset-x-0 lg:-top-[110px] lg:-bottom-[110px] lg:overflow-hidden";
// One part of the screen: in the column with 10 px each side, at its stage place from 64 rem.
const PART = "pointer-events-auto z-10 px-[10px] lg:absolute lg:px-0";
// A state with no map: its text centred where the map would be (section 6.15).
const STATE = `${MAP_SCREEN} flex h-[62dvh] items-center justify-center p-[10px] lg:h-auto`;

/**
 * Below 64 rem the card lies under the map, below the fold (section 9.4): scrolls it into view,
 * smoothly unless the reader asks for reduced motion. From 64 rem the card is on the map.
 */
function revealOnPhone(card: HTMLElement | null): void {
  if (card === null || matchMedia("(min-width: 64rem)").matches) return;
  card.scrollIntoView({
    block: "nearest",
    behavior: prefersReducedMotion() ? "instant" : "smooth",
  });
}

// The legend starts at 60.05 px and is 349 px wide. Allow 4 px for its focus outline and a
// 10 px gap to the card and journal column.
const LEFT_COLUMN_CLEARANCE = "lg:[--left-column-clearance:423.05px]";
const JOURNAL_WIDTH = "lg:max-w-[calc(100%-var(--left-column-clearance)-45.7px)]";
const TRACKER_GRID = [
  "lg:col-span-2 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:grid lg:grid-cols-subgrid lg:grid-rows-subgrid",
  "lg:[&>[data-part=tracker-body]]:contents",
  "lg:[&_[data-part=tracker-title]]:col-start-2 lg:[&_[data-part=tracker-title]]:row-start-1 lg:[&_[data-part=tracker-title]]:justify-self-end",
  "lg:[&_[data-part=tracker-objectives]]:col-span-2 lg:[&_[data-part=tracker-objectives]]:col-start-1 lg:[&_[data-part=tracker-objectives]]:row-start-2 lg:[&_[data-part=tracker-objectives]]:mr-[0.05px]",
  "lg:[&_[data-part=tracker-objectives]]:min-h-0 lg:[&_[data-part=tracker-objectives]]:min-w-0 lg:[&_[data-part=tracker-objectives]]:overflow-x-hidden lg:[&_[data-part=tracker-objectives]]:overflow-y-auto",
  "lg:[&_[data-part=tracker-objectives]>li>*]:max-w-full",
].join(" ");

export function Region(): ReactNode {
  const { t } = useTranslation();
  const id = useRegionParam();
  const result = useDataAtom(regionAtom(id));
  const entry = useDataAtom(entryAtom);
  const stringsResult = useDataAtom(stringsAtom(DEFAULT_LOCALE));
  // Loading or failed counts as none: the map and the layer switch work without them, and the
  // pins are badges until the art arrives.
  const featuresResult = useDataAtom(featuresAtom(id));
  const index = successOf(useDataAtom(interiorsAtom(id)));
  const questsResult = useDataAtom(questsAtom(id));
  const quests = successOf(questsResult);
  const legend = successOf(useDataAtom(legendAtom));
  const art = successOf(useDataAtom(pinArtAtom));
  const filters = useAtomValue(filtersAtom);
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
  const [helpOpen, setHelpOpen] = useState(false);
  // Below 64 rem the legend is closed until the Filters button opens it (section 9.4).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [questsOpen, setQuestsOpen] = useState(() => matchMedia("(min-width: 64rem)").matches);
  const journalBox = useRef<HTMLDivElement>(null);
  const cardBox = useRef<HTMLDivElement>(null);
  const { search, setSearch } = useRegionSearch();
  const { labels, searchEntries } = useAtomValue(regionNamesAtom(id));
  const strings = successOf(stringsResult);

  const region = successOf(result);
  const features = successOf(featuresResult)?.features;
  // A selection that names no loaded feature shows no card and stays in the URL.
  const selected = features?.find((feature) => feature.id === search.sel);
  const selectedLabel =
    selected === undefined ? undefined : featureLabel(selected, strings, legend);
  const journalClearance = questsOpen && selectedLabel !== undefined;
  // Reserve room for the card below the journal, including when the title or buttons reflow.
  // The card is keyed by the selection, so a new selection is a new element to observe.
  useLayoutEffect(() => {
    const journal = journalBox.current;
    const card = cardBox.current;
    if (!journalClearance || journal === null || card === null) return;
    const property = "--w3-quest-card-height";
    const measure = () =>
      journal.style.setProperty(property, `${card.getBoundingClientRect().height}px`);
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
          {/* Section 6.15: 23 px #b8aa98. */}
          <p className="text-w3-body w3-type-body">{t("region.loading")}</p>
        </div>
      );
    }
    // A defect or an interruption carries no typed error: it is a failed load too.
    // A manifest the entry lists but the host answers with 404 is a failed load too.
    const notFound = failureOf(result)?._tag === "ManifestNotListedError";
    return (
      <div className={STATE}>
        <MessagePanel>
          <h2>{notFound ? t("region.notFound") : t("region.loadFailed")}</h2>
          {notFound ? (
            <Link to="/" className={TEXT_BUTTON}>
              {t("nav.home")}
            </Link>
          ) : null}
        </MessagePanel>
      </div>
    );
  }

  const listed = successOf(entry)?.regions.find((candidate) => candidate.id === id);
  const name = listed === undefined ? id : regionName(listed, strings);
  const camera = cameraOf(search);
  // The stored view counts only when the URL names neither a view nor a layer: a link always
  // shows what it says.
  const restored = camera === undefined && search.layer === undefined ? lastView : undefined;
  const layer = effectiveLayer(region.manifest, search.layer ?? restored?.layer);
  const quest = quests?.quests.find(({ id }) => id === search.quest);
  const revealed = quest !== undefined && spoilers.includes(quest.id);
  const tracking = !questsOpen && quest !== undefined;
  const questLoadFailed = isSettledFailure(questsResult);
  const interiors = index?.interiors ?? [];
  const selectQuest = (quest: QuestId | undefined) =>
    setSearch({ quest, sel: undefined, floor: undefined });
  const focusObjective = ({ x, y, sel }: Focus) =>
    setSearch({ x, y, res: camera?.res ?? map?.getView().getResolution(), sel, floor: undefined });
  const floors = index === undefined ? new Map<FeatureId, FloorId>() : entranceFloors(index);
  const selectedFloor = selected === undefined ? undefined : floors.get(selected.id);
  const open =
    index === undefined || search.floor === undefined ? undefined : findFloor(index, search.floor);
  // A URL or Forward can open the dialog without going through a map event.
  if (open !== undefined && preview !== undefined) setPreview(undefined);
  const previewFloor =
    index === undefined || preview === undefined ? undefined : findFloor(index, preview.floor);
  const interiorName = open?.interior.entrances.some(({ featureId }) => featureId === selected?.id)
    ? selectedLabel
    : undefined;
  const openFloor = (floor: FloorId, feature?: FeatureId): void => {
    setSearch(feature === undefined ? { floor } : { sel: feature, floor });
  };

  const focusSearch = () => searchField.current?.focus();
  const toggleFilters = () => setFiltersOpen((open) => !open);
  const toggleQuests = () => setQuestsOpen((open) => !open);
  const showHelp = () => setHelpOpen(true);
  const clearSelection = () => setSearch({ sel: undefined }, { replace: true });
  const changeLayer = (kind: LayerKind) => {
    setSearch({ layer: kind }, { replace: true });
    if (camera !== undefined) setLastView({ ...camera, layer: kind });
  };
  const nextLayer =
    availableLayers(region.manifest).length < 2 ? undefined : stepLayer(region.manifest, layer, 1);
  const floorDown = open?.interior.floors[open.number - 2]?.id;
  const floorUp = open?.interior.floors[open.number]?.id;
  const previewShown = previewFloor !== undefined;
  let close: (() => void) | undefined;
  // The preview listens for Escape on the document, and a dialog or result list handles its own.
  if (!previewShown) {
    if (selected !== undefined) close = clearSelection;
    else if (filtersOpen) close = () => setFiltersOpen(false);
    else if (search.sel !== undefined) close = clearSelection;
  }

  // Two stage layers around the map. The heading, search, quests, legend, map, layer switch and card
  // follow section 6.12's Tab order, which is also the column's order below 64 rem.
  return (
    <div className={`${MAP_SCREEN} ${LEFT_COLUMN_CLEARANCE} flex flex-col gap-[10px] lg:block`}>
      <MapShortcuts
        handlers={{
          search: focusSearch,
          searchPalette: focusSearch,
          close,
          layer: nextLayer === undefined ? undefined : () => changeLayer(nextLayer),
          filters: toggleFilters,
          floorDown:
            floorDown === undefined
              ? undefined
              : () => setSearch({ floor: floorDown }, { replace: true }),
          floorUp:
            floorUp === undefined
              ? undefined
              : () => setSearch({ floor: floorUp }, { replace: true }),
          help: showHelp,
          quests: quests === undefined ? undefined : toggleQuests,
        }}
      />
      <div className={STAGE}>
        <div className={`${PART} lg:top-[116.7px] lg:left-[59.2px]`}>
          <RegionName name={name} />
        </div>
        {/* Section 9.2. The result list ends above the legend's up arrow, which is 468.7 px above
            the screen's bottom (row 6's top at y 633.6 of 1080, the arrow 22.3 px above it), and
            scrolls: 228 is the field's bottom, and 1.3 px are left between. It keeps at least
            three 35 px rows, so on screens shorter than about 803 px it overlaps the legend and
            its z-index keeps it on top. */}
        <div
          className={`${PART} z-[11] lg:top-[178px] lg:left-[59.2px] lg:w-[329.2px] lg:[--search-results-max-height:max(105px,calc(100dvh-698px))]`}
        >
          <SearchBox
            key={id}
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
              setSearch({ sel: feature.id }, { replace: true });
              if (map !== undefined)
                moveTo(map.getView(), [feature.position.x, feature.position.y]);
            }}
          />
        </div>
        {/* The panel and tracker rows start at stage y 231.05. While tracking, the tracker title
            keeps the original top-right anchor and the toggle sits immediately before it. */}
        <div
          ref={journalBox}
          className={`${PART} ${JOURNAL_WIDTH} flex min-w-0 flex-col gap-[10px] lg:pointer-events-none lg:top-[175.3px] lg:right-[45.7px] lg:bottom-[120px] lg:items-end lg:gap-[9.74px] ${tracking ? "lg:grid lg:w-[665.85px] lg:grid-cols-[1fr_auto] lg:grid-rows-[46.01px_minmax(0,1fr)] lg:gap-x-[10px]" : ""} ${journalClearance ? "lg:max-[1914px]:bottom-[max(120px,calc(105.78px+var(--w3-quest-card-height)+10px))]" : ""}`}
        >
          <div className="pointer-events-auto lg:z-[1] lg:col-start-1 lg:row-start-1 lg:justify-self-end">
            <TrackerTitle
              title={t("quests.heading")}
              toggle={{ open: questsOpen, keys: ariaKeys(["quests"]), onToggle: toggleQuests }}
            />
          </div>
          {questsOpen && quests !== undefined ? (
            <QuestPanel
              key={id}
              quests={quests}
              strings={strings}
              interiors={interiors}
              selected={search.quest}
              onSelect={selectQuest}
              onFocus={focusObjective}
            />
          ) : null}
          {tracking ? (
            <QuestTracker
              key={quest.id}
              quest={quest}
              strings={strings}
              interiors={interiors}
              revealed={revealed}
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
        </div>
        <div className={`${PART} lg:hidden`}>
          <Button
            className={TEXT_BUTTON}
            aria-expanded={filtersOpen}
            aria-keyshortcuts={ariaKeys(["filters"])}
            onClick={toggleFilters}
          >
            {t("filters.heading")}
          </Button>
        </div>
        {/* Section 9.2: the legend is raised above the shortcuts button and its own scroll arrow
            has room below the rows. Below 64 rem,
            section 12's filter list on phones: the same rows in the panel fill, with room for
            the arrows above and below the six rows, over the map's top (section 9.4). The
            section is the column's item just before the map, with no height and the gap taken
            back, so the panel lies over the map and keeps its place in the Tab order. */}
        <section
          aria-label={t("filters.heading")}
          className={`${PART} ${filtersOpen ? "" : "hidden"} max-lg:-mb-[10px] max-lg:h-0 lg:bottom-[calc(1080px-808.6px-35px)] lg:left-[60.05px] lg:block`}
        >
          <div className="max-lg:flex max-lg:justify-center max-lg:bg-w3-panel max-lg:py-[26px]">
            <MapFilters
              legend={legend}
              strings={strings}
              counts={countFeatures(features ?? [], filters)}
              art={art}
            />
          </div>
        </section>
      </div>
      <div className={MAP_BOX}>
        <AtlasMap
          region={region}
          camera={camera ?? restored}
          layer={layer}
          onMapReady={setMap}
          onCameraChange={(next) => {
            setSearch(restored?.layer === undefined ? next : { ...next, layer: restored.layer }, {
              replace: true,
            });
            setLastView(layer === undefined ? next : { ...next, layer });
          }}
        >
          {index === undefined ? null : (
            <FootprintLayer
              key={`footprints:${id}`}
              index={index}
              hovered={previewFloor?.floor.id}
            />
          )}
          {features === undefined ? null : (
            <FeatureLayer
              key={id}
              features={features}
              filters={filters}
              selected={search.sel}
              art={art}
              labels={labels}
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
              onSelect={(feature) => setSearch({ sel: feature }, { replace: true })}
              onOpen={openFloor}
              onPreview={(target) => {
                if (target === undefined) {
                  setPreview(undefined);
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
        {/* Section 9.2: the game's vignette (worldmap 786, Task 8's bitmap) in the game's mask,
            (-2.25, 95.75) to (1917.75, 975.75), held at the stage's margins from the screen's
            edges, so it is fitted to the map area and stretches with it (w3-vignette). */}
        <div
          aria-hidden="true"
          className="absolute top-[95.75px] right-[2.25px] bottom-[104.25px] left-[-2.25px] w3-vignette max-lg:hidden"
        />
        {/* Section 9.2: the help opener sits above the switch, anchored at the bottom left. */}
        <div
          className={`${PART} flex flex-col items-start gap-[10px] lg:bottom-[calc(1080px-914px-47.15px)] lg:left-[47.84px] lg:gap-[5px]`}
        >
          <Button
            variant="outline"
            className={`${TEXT_BUTTON} w-[136px] max-w-full lg:min-h-[34px]`}
            aria-haspopup="dialog"
            aria-keyshortcuts={ariaKeys(["help"])}
            onClick={showHelp}
          >
            {t("shortcuts.open")}
          </Button>
          <LayerSwitch
            manifest={region.manifest}
            value={layer}
            keyShortcuts={ariaKeys(["layer"])}
            onChange={changeLayer}
            className="max-w-full"
          />
        </div>
        {/* Section 6.8: shift the stage anchor right to clear the left column, including
            the legend's focus outline. Keep 10 px at the right edge as the card narrows. */}
        {/* Keyed by the selection, so that each new selection, or one restored from the URL,
            calls revealOnPhone again. */}
        {selectedLabel === undefined ? null : (
          <div
            key={search.sel}
            ref={cardBox}
            className={`${PART} lg:bottom-[calc(1080px-974.22px)] lg:left-(--card-left) lg:max-w-[calc(100%-var(--card-left)-10px)] lg:[--card-left:max(calc(50%-317.73px),var(--left-column-clearance))]`}
          >
            <FeatureCard
              ref={revealOnPhone}
              title={selectedLabel}
              onOpen={selectedFloor === undefined ? undefined : () => openFloor(selectedFloor)}
              onClose={clearSelection}
            />
          </div>
        )}
        {open === undefined && preview !== undefined && previewFloor !== undefined ? (
          <FloorPreview
            key={preview.floor}
            found={previewFloor}
            baseUrl={region.baseUrl}
            position={previewPosition}
            pinned={preview.pinned}
            onOpen={() => openFloor(preview.floor)}
          />
        ) : null}
      </div>
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
      <InteriorDialog
        open={open}
        baseUrl={region.baseUrl}
        name={interiorName}
        markers={quest === undefined ? undefined : floorMarkers(quest, revealed, strings)}
        onFloorChange={(floor) => setSearch({ floor }, { replace: true })}
        onClose={() => setSearch({ floor: undefined }, { replace: true })}
      />
    </div>
  );
}
