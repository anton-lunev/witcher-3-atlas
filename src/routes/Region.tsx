import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  DEFAULT_LOCALE,
  entryAtom,
  failureOf,
  isSettledFailure,
  regionAtom,
  stringsAtom,
  successOf,
  useDataAtom,
} from "../data/atlas-data.ts";
import { regionName } from "../data/names.ts";
import { AtlasMap } from "../map/AtlasMap.tsx";
import { LayerSwitch } from "../map/LayerSwitch.tsx";
import { effectiveLayer } from "../map/region.ts";
import { cameraOf, useRegionParam, useRegionSearch } from "../state/url.ts";
import { TEXT_BUTTON } from "../ui/classes.ts";
import { MessagePanel } from "../ui/MessagePanel.tsx";
import { RegionName } from "../ui/RegionName.tsx";

// docs/ui.md sections 9.1 and 9.2. From 64 rem the page is the game's map screen: the map area
// runs from 110 px below the top to 110 px above the bottom, full width (`mcVisibleArea`), and the
// parts sit at their 1080p places on the screen. Below 64 rem it is one column (section 9.4).
const MAP_SCREEN = "lg:fixed lg:inset-x-0 lg:top-[110px] lg:bottom-[110px]";
// The map's own box: 62dvh tall in the column, the whole map area from 64 rem.
const MAP_BOX = "relative h-[62dvh] overflow-hidden lg:absolute lg:inset-0 lg:h-auto";
// From 64 rem, the whole screen (the 1920 x 1080 stage at that size) laid over the map area, so
// that each part is placed by section 9.2's stage numbers as written. Section 9.2 names nothing
// that clips the vignette, so the screen's own box does. The map takes the pointer wherever no part
// is. Below 64 rem a stage layer adds no box, and its parts are items of the column. The page's
// header and footer sit above it (Root).
const STAGE =
  "max-lg:contents lg:pointer-events-none lg:absolute lg:inset-x-0 lg:-top-[110px] lg:-bottom-[110px] lg:overflow-hidden";
// One part of the screen: in the column with 10 px each side, at its stage place from 64 rem.
const PART = "pointer-events-auto z-10 px-[10px] lg:absolute lg:px-0";
// A state with no map: its text centred where the map would be (section 6.15).
const STATE = `${MAP_SCREEN} flex h-[62dvh] items-center justify-center p-[10px] lg:h-auto`;

export function Region(): ReactNode {
  const { t } = useTranslation();
  const id = useRegionParam();
  const result = useDataAtom(regionAtom(id));
  const entry = useDataAtom(entryAtom);
  const strings = useDataAtom(stringsAtom(DEFAULT_LOCALE));
  const { search, setSearch } = useRegionSearch();

  const region = successOf(result);
  if (region === undefined) {
    // A failure that is being asked for again is a load in progress.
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
  const name = listed === undefined ? id : regionName(listed, successOf(strings));
  const layer = effectiveLayer(region.manifest, search.layer);

  // Two stage layers around the map, so that the page reads heading, map, layer switch, which is
  // also the column's order below 64 rem and the keyboard's order.
  return (
    <div className={`${MAP_SCREEN} flex flex-col gap-[10px] lg:block`}>
      <div className={STAGE}>
        <div className={`${PART} lg:top-[116.7px] lg:left-[59.2px]`}>
          <RegionName name={name} />
        </div>
      </div>
      <div className={MAP_BOX}>
        <AtlasMap
          region={region}
          camera={cameraOf(search)}
          layer={layer}
          onCameraChange={(camera) => setSearch(camera, { replace: true })}
        />
      </div>
      <div className={STAGE}>
        {/* Section 9.2: the game's vignette over the map's left part (worldmap 786, Task 8's bitmap),
            from x -524 of the centred 1920 px stage and from the top of the screen. */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-0 left-[calc(50%-1484px)] h-[1053.5px] w-[2930.5px] w3-vignette max-lg:hidden"
        />
        {/* Anchored bottom left: 1080 - y - height from the screen's bottom. */}
        <div className={`${PART} lg:bottom-[calc(1080px-914px-47.15px)] lg:left-[47.84px]`}>
          <LayerSwitch
            manifest={region.manifest}
            value={layer}
            onChange={(kind) => setSearch({ layer: kind }, { replace: true })}
          />
        </div>
      </div>
    </div>
  );
}
