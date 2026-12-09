import { useAtom, useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import type { AsyncResult } from "effect/reactivity";
import type OlMap from "ol/Map";
import { useRef, useState, type ReactNode } from "react";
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
  regionAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { featureLabel, regionName, textOf } from "../data/names.ts";
import type { FeatureId, FeaturesFile, LayerKind, StringsFile } from "../data/schema.ts";
import { findFloor } from "../interiors/model.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { FeatureLayer } from "../map/FeatureLayer.tsx";
import { countFeatures } from "../map/filters.ts";
import { LayerSwitch } from "../map/LayerSwitch.tsx";
import { MapInteractions } from "../map/MapInteractions.tsx";
import { moveTo } from "../map/motion.ts";
import { pinArtAtom } from "../map/pin-art.ts";
import { availableLayers, effectiveLayer, stepLayer } from "../map/region.ts";
import type { PreviewTarget } from "../map/selection.ts";
import type { SearchEntry } from "../search/index.ts";
import { MapShortcuts } from "../shortcuts/MapShortcuts.tsx";
import { ShortcutHelp } from "../shortcuts/ShortcutHelp.tsx";
import { useShortcutAria } from "../shortcuts/useShortcutAria.ts";
import { filtersAtom, lastViewAtom } from "../state/preferences.ts";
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

/** Only pins with a name of their own get a label (docs/ui.md section 7.2). */
function labelsOf(
  stringsResult: AsyncResult.AsyncResult<StringsFile, unknown>,
  featuresResult: AsyncResult.AsyncResult<FeaturesFile, unknown>,
): ReadonlyMap<FeatureId, string> {
  if (stringsResult._tag !== "Success" || featuresResult._tag !== "Success") return new Map();
  const strings = stringsResult.value;
  return new Map(
    featuresResult.value.features.flatMap((feature) => {
      const text = textOf(strings, feature.nameStringId);
      return text === undefined ? [] : [[feature.id, text] as const];
    }),
  );
}

export function Region(): ReactNode {
  const { t } = useTranslation();
  const id = useRegionParam();
  const result = useDataAtom(regionAtom(id));
  const entry = useDataAtom(entryAtom);
  const stringsResult = useDataAtom(stringsAtom(DEFAULT_LOCALE));
  // Loading or failed counts as none: the map and the layer switch work without them, and the
  // pins are badges until the art arrives.
  const featuresResult = useDataAtom(featuresAtom(id));
  const interiorIndex = successOf(useDataAtom(interiorsAtom(id)));
  const legend = successOf(useDataAtom(legendAtom));
  const art = successOf(useDataAtom(pinArtAtom));
  const filters = useAtomValue(filtersAtom);
  const [lastView, setLastView] = useAtom(lastViewAtom(id));
  const [map, setMap] = useState<OlMap>();
  const [preview, setPreview] = useState<PreviewTarget>();
  const searchField = useRef<HTMLInputElement>(null);
  const ariaKeys = useShortcutAria();
  const [helpOpen, setHelpOpen] = useState(false);
  // Below 64 rem the legend is closed until the Filters button opens it (section 9.4).
  const [filtersOpen, setFiltersOpen] = useState(false);
  const { search, setSearch } = useRegionSearch();

  const region = successOf(result);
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

  const strings = successOf(stringsResult);
  const features = successOf(featuresResult)?.features;
  const listed = successOf(entry)?.regions.find((candidate) => candidate.id === id);
  const name = listed === undefined ? id : regionName(listed, strings);
  const camera = cameraOf(search);
  // The stored view counts only when the URL names neither a view nor a layer: a link always
  // shows what it says.
  const restored = camera === undefined && search.layer === undefined ? lastView : undefined;
  const layer = effectiveLayer(region.manifest, search.layer ?? restored?.layer);
  // The compiler caches the shared names by their atom results, so camera and selection updates
  // reuse the same search entries.
  const labels = labelsOf(stringsResult, featuresResult);
  const searchEntries = Array.from(labels, ([id, text]): SearchEntry => ({
    id,
    text,
    kind: "feature",
  }));
  // A selection that names no loaded feature shows no card and stays in the URL.
  const selected = features?.find((feature) => feature.id === search.sel);

  const focusSearch = () => searchField.current?.focus();
  const toggleFilters = () => setFiltersOpen((open) => !open);
  const showHelp = () => setHelpOpen(true);
  const clearSelection = () => setSearch({ sel: undefined }, { replace: true });
  const changeLayer = (kind: LayerKind) => {
    setSearch({ layer: kind }, { replace: true });
    if (camera !== undefined) setLastView({ ...camera, layer: kind });
  };
  const nextLayer =
    availableLayers(region.manifest).length < 2 ? undefined : stepLayer(region.manifest, layer, 1);
  const open =
    interiorIndex === undefined || search.floor === undefined
      ? undefined
      : findFloor(interiorIndex, search.floor);
  const floorDown = open?.interior.floors[open.number - 2]?.id;
  const floorUp = open?.interior.floors[open.number]?.id;
  const previewShown =
    preview !== undefined &&
    interiorIndex !== undefined &&
    findFloor(interiorIndex, preview.floor) !== undefined;
  let close: (() => void) | undefined;
  // The preview listens for Escape on the document, and a dialog or result list handles its own.
  if (!previewShown) {
    if (selected !== undefined) close = clearSelection;
    else if (filtersOpen) close = () => setFiltersOpen(false);
    else if (search.sel !== undefined) close = clearSelection;
  }

  // Two stage layers around the map. The heading, search, legend, map, layer switch and card
  // follow section 6.12's Tab order, which is also the column's order below 64 rem.
  return (
    <div className={`${MAP_SCREEN} flex flex-col gap-[10px] lg:block`}>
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
        }}
      />
      <div className={STAGE}>
        <div className={`${PART} lg:top-[116.7px] lg:left-[59.2px]`}>
          <RegionName name={name} />
        </div>
        {/* Section 9.2. The results can overlap the legend on shorter screens. */}
        <div className={`${PART} z-[11] lg:top-[178px] lg:left-[59.2px] lg:w-[329.2px]`}>
          <SearchBox
            key={id}
            ref={searchField}
            keyShortcuts={ariaKeys(["search", "searchPalette"])}
            entries={searchEntries}
            onChoose={(entry) => {
              const feature = features?.find((candidate) => candidate.id === entry.id);
              if (feature === undefined) return;
              setSearch({ sel: feature.id }, { replace: true });
              if (map !== undefined)
                moveTo(map.getView(), [feature.position.x, feature.position.y]);
            }}
          />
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
        {/* Section 9.2: the legend's row 1 at (60.05, 856.6), anchored bottom left. Below 64 rem,
            section 12's filter list on phones: the same rows in the panel fill, with room for
            the arrows above and below the six rows, over the map's top (section 9.4). The
            section is the column's item just before the map, with no height and the gap taken
            back, so the panel lies over the map and keeps its place in the Tab order. */}
        <section
          aria-label={t("filters.heading")}
          className={`${PART} ${filtersOpen ? "" : "hidden"} max-lg:-mb-[10px] max-lg:h-0 lg:bottom-[calc(1080px-856.6px-35px)] lg:left-[60.05px] lg:block`}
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
          {/* Task 13 connects the interior actions and renders the preview. */}
          <MapInteractions
            floorOf={() => undefined}
            onSelect={(feature) => setSearch({ sel: feature }, { replace: true })}
            onOpen={() => {}}
            onPreview={setPreview}
            onEnter={() => {}}
          />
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
        {/* Section 9.2: the help opener shares the layer switch's bottom edge on desktop. */}
        <div
          className={`${PART} flex flex-wrap items-center gap-[10px] lg:bottom-[calc(1080px-914px-47.15px)] lg:left-[47.84px] lg:items-end`}
        >
          <LayerSwitch
            manifest={region.manifest}
            value={layer}
            keyShortcuts={ariaKeys(["layer"])}
            onChange={changeLayer}
            className="max-lg:w-auto max-lg:min-w-[180px] max-lg:max-w-[348.42px] max-lg:flex-1"
          />
          <Button
            variant="outline"
            className={`${TEXT_BUTTON} max-w-[226px] wrap-anywhere whitespace-normal max-lg:w-[42%]`}
            aria-haspopup="dialog"
            aria-keyshortcuts={ariaKeys(["help"])}
            onClick={showHelp}
          >
            {t("shortcuts.open")}
          </Button>
        </div>
        {/* Section 9.2: keep the card at least 10 px past the toolbar's reserved width. The card
            shrinks to fit the right margin on narrow desktops. */}
        {selected === undefined ? null : (
          <div
            className={`${PART} lg:bottom-[calc(1080px-974.22px)] lg:left-[max(642.27px,calc(50%-317.73px))] lg:w-[min(618.28px,calc(100%-652.27px))] lg:[&>section]:max-w-full`}
          >
            <FeatureCard
              title={featureLabel(selected, strings, legend)}
              onOpen={undefined}
              onClose={clearSelection}
            />
          </div>
        )}
      </div>
      <ShortcutHelp open={helpOpen} onClose={() => setHelpOpen(false)} />
    </div>
  );
}
