import { useRegionIntent } from "./prepare.ts";
import { createLink } from "@tanstack/react-router";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/react/menu";
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useState, type ComponentProps, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { successOf, useOptionalDataAtom, worldViewAtom } from "../data/atlas-data.ts";
import type { AtlasEntry, RegionId, StringsFile } from "../data/schema.ts";
import { worldPlaces } from "../data/world-places.ts";
import { formatList } from "../i18n/numbers.ts";
import { CONTROL_FRAME, CONTROL_GAP, CONTROL_PAD_X, HEADER_LINE } from "./classes.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";
import { useTruncatedTitle } from "./truncated-title.ts";

type Region = AtlasEntry["regions"][number];

// Router matches every link to the same map, including links to a specific camera.
const Destination = createLink(function Destination({
  currentMap,
  ...props
}: ComponentProps<"a"> & { readonly currentMap: boolean }) {
  return <a {...props} aria-current={currentMap ? "page" : undefined} />;
});

export function RegionSwitcher(props: {
  readonly current: RegionId;
  readonly name: string;
  readonly regions: ReadonlyArray<Region>;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const intent = useRegionIntent();
  const [opened, setOpened] = useState(false);
  const ratio = usePixelRatio();
  const nameTitle = useTruncatedTitle(props.name);
  // Hub art and cameras are only shown in the open menu, so a region page does not fetch world-view.json on load.
  const world = successOf(useOptionalDataAtom(opened, worldViewAtom));
  // As the world view lists them: Velen's two hubs are two entries, each with its own camera.
  const places = opened ? worldPlaces(world?.hubs ?? [], props.regions, props.strings) : [];
  const here = places.filter((place) => place.region === props.current);
  const map = here.find((place) => place.hub?.camera === undefined) ?? here[0];
  return (
    <div className="min-w-0 lg:flex-1">
      <h2 className="sr-only">{props.name}</h2>
      <Menu
        onOpenChange={(open) => {
          if (open) setOpened(true);
        }}
      >
        <MenuTrigger
          aria-label={t("region.switch", { name: props.name })}
          className={`w3-control w3-frame ${HEADER_LINE} w3-sel-map h-12 max-w-full cursor-pointer ${CONTROL_GAP} transition-colors ease-out w3-type-header lg:w-full lg:justify-between aria-expanded:after:visible`}
        >
          {/* A long name truncates in the narrow header; the tooltip and the open menu show it whole. */}
          <span ref={nameTitle.ref} className="truncate" title={nameTitle.title}>
            {props.name}
          </span>
          <ChevronDownIcon aria-hidden="true" className="size-4 shrink-0" />
        </MenuTrigger>
        <MenuContent
          aria-label={t("home.regions")}
          align="start"
          sideOffset={4}
          className={`${CONTROL_FRAME} max-h-(--available-height) max-w-(--available-width) min-w-(--anchor-width) overflow-y-auto overscroll-y-contain p-1`}
        >
          {places.map(({ key, region, hub, name }) => {
            const current = key === map?.key;
            // The first hub reuses its region's row so loading the hub data keeps menu focus.
            const value =
              places.find((place) => place.region === region)?.key === key
                ? `region:${region}`
                : `hub:${key}`;
            // Novigrad and Velen are one map in the game: each entry says so.
            const sharing = places.flatMap((other) =>
              other.region === region && other.key !== key ? [other.name] : [],
            );
            return (
              <MenuItem
                key={value}
                value={value}
                render={
                  <Destination
                    to="/$region"
                    {...intent(region)}
                    params={{ region }}
                    search={hub?.camera ?? {}}
                    currentMap={current}
                  />
                }
                className={`w3-sel-map flex min-h-12 cursor-pointer items-center ${CONTROL_GAP} bg-w3-list-band ${CONTROL_PAD_X} py-1 transition-colors ease-out w3-type-row hover:bg-w3-row-hover hover:text-w3-bright aria-[current=page]:text-w3-bright data-[highlighted]:after:visible`}
              >
                {hub === undefined ? (
                  <span aria-hidden="true" className="h-10 w-11 shrink-0" />
                ) : (
                  <img
                    alt=""
                    aria-hidden="true"
                    src={`${import.meta.env.BASE_URL}${artFile(hub.rest.files, ratio)}`}
                    className="h-10 w-11 shrink-0 object-contain"
                  />
                )}
                <span className="grid min-w-0 flex-1">
                  <span>{name}</span>
                  {sharing.length === 0 ? null : (
                    <span className="text-w3-sub w3-type-counter">
                      {region !== props.current
                        ? t("home.card.shared", { names: formatList(sharing, i18n.language) })
                        : current
                          ? t("region.currentMap")
                          : t("region.viewHere")}
                    </span>
                  )}
                </span>
                <CheckIcon
                  aria-hidden="true"
                  className={`size-4 shrink-0 ${current ? "" : "invisible"}`}
                />
              </MenuItem>
            );
          })}
        </MenuContent>
      </Menu>
    </div>
  );
}
