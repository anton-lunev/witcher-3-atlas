import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import { type CSSProperties, type ReactNode, useId, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { regionName, textOf } from "../data/names.ts";
import type { AtlasEntry, StringsFile, WorldArt, WorldHub, WorldViewFile } from "../data/schema.ts";
import { HINT_LABEL, TEXT_BUTTON } from "./classes.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";
import "./world-view.css";

declare module "react" {
  interface CSSProperties {
    "--u"?: string;
  }
}

type Box = readonly [number, number, number, number];
type Region = AtlasEntry["regions"][number];

// Room round the icons for the labels that reach past them; a longer label scrolls (docs/ui.md section 6.16).
const ROOM = [64, 24] as const;
// Tailwind's sm: below it the map scrolls, so its links are also a list under it.
const SMALL = "(max-width: 39.99rem)";

const subscribeSmall = (change: () => void): (() => void) => {
  const query = matchMedia(SMALL);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
const isSmall = (): boolean => matchMedia(SMALL).matches;

const stagePx = (value: number): string => `calc(${value} * var(--u))`;

export interface WorldPlace {
  readonly key: string;
  readonly region: Region["id"];
  readonly hub: WorldHub | undefined;
  readonly name: string;
}

// The hubs top to bottom, so the tab order follows the map, then the regions without a hub.
export function worldPlaces(
  hubs: ReadonlyArray<WorldHub>,
  regions: ReadonlyArray<Region>,
  strings: StringsFile | undefined,
): Array<WorldPlace> {
  const shown = hubs
    .flatMap((hub) => {
      const region = regions.find((candidate) => candidate.id === hub.region);
      return region === undefined
        ? []
        : [
            {
              key: hub.hub,
              region: region.id,
              hub,
              name: textOf(strings, hub.nameStringId) ?? regionName(region, strings),
            },
          ];
    })
    .toSorted((a, b) => a.hub.rest.box[1] - b.hub.rest.box[1]);
  const others = regions
    .filter((region) => !shown.some((place) => place.region === region.id))
    .map((region) => ({
      key: region.id,
      region: region.id,
      hub: undefined,
      name: regionName(region, strings),
    }));
  return [...shown, ...others];
}

// A box placed from `origin`, both in stage px.
const placed = (box: Box, origin: readonly [number, number]): CSSProperties => ({
  left: stagePx(box[0] - origin[0]),
  top: stagePx(box[1] - origin[1]),
  width: stagePx(box[2]),
  height: stagePx(box[3]),
});

// Opens a stage larger than the window, on a phone, at the hubs' mean centre, where most of them sit.
function centre(node: HTMLElement | null): void {
  if (node === null) return;
  const hubs = [...node.querySelectorAll("[data-hub]")].map((hub) => hub.getBoundingClientRect());
  if (hubs.length === 0) return;
  const frame = node.getBoundingClientRect();
  const mean = (values: ReadonlyArray<number>): number =>
    values.reduce((sum, value) => sum + value, 0) / values.length;
  node.scrollTo({
    left:
      node.scrollLeft +
      mean(hubs.map((hub) => hub.left + hub.width / 2)) -
      frame.left -
      frame.width / 2,
    top:
      node.scrollTop +
      mean(hubs.map((hub) => hub.top + hub.height / 2)) -
      frame.top -
      frame.height / 2,
  });
}

export function WorldView(props: {
  readonly file: WorldViewFile;
  readonly regions: ReadonlyArray<Region>;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const ratio = usePixelRatio();
  const small = useSyncExternalStore(subscribeSmall, isSmall);
  const { file, regions, strings } = props;
  const places = worldPlaces(file.hubs, regions, strings);
  const shown = places.flatMap(({ hub, name }) => (hub === undefined ? [] : [{ hub, name }]));
  const others = places.filter(({ hub }) => hub === undefined);
  const [x, y, width, height] = file.view;
  const origin = [x + width / 2, y + height / 2] as const;
  const viewWidth = width + 2 * ROOM[0];
  const viewHeight = height + 2 * ROOM[1];
  const labelSize = Math.max(1, ...shown.map(({ hub }) => hub.label.size));
  const src = (art: WorldArt): string => `${import.meta.env.BASE_URL}${artFile(art.files, ratio)}`;
  return (
    <nav
      aria-label={t("home.regions")}
      className="fixed inset-0 flex flex-col max-sm:overflow-y-auto"
    >
      {/* First in the tab order, as it is first at the top left. */}
      {small || others.length === 0 ? null : (
        <RegionList
          heading={t("home.otherRegions")}
          className="absolute top-2.5 left-2.5 z-10 lg:top-15 lg:left-15"
          items={others}
        />
      )}
      <div className="relative shrink-0 max-sm:h-[75dvh] sm:min-h-0 sm:flex-1">
        <div ref={centre} className="w3-world size-full overflow-auto">
          <div
            className="relative"
            style={{
              // Fits the hubs in the window; on a small screen the labels stay 1 rem and the stage scrolls.
              "--u": `max(min(calc(100cqw / ${viewWidth}), calc(100cqh / ${viewHeight})), calc(1rem / ${labelSize}))`,
              width: `max(100%, ${stagePx(viewWidth)})`,
              height: `max(100%, ${stagePx(viewHeight)})`,
            }}
          >
            {/* Clipped to the stage, where the labels may reach past it. */}
            <div className="absolute inset-0 overflow-clip">
              <div className="absolute top-1/2 left-1/2">
                <img
                  alt=""
                  aria-hidden="true"
                  src={src(file.backdrop)}
                  className="absolute block max-w-none"
                  style={placed(file.backdrop.box, origin)}
                />
                <img
                  alt=""
                  aria-hidden="true"
                  src={src(file.edge)}
                  className="absolute block max-w-none"
                  style={placed(file.edge.box, origin)}
                />
              </div>
            </div>
            <div className="absolute top-1/2 left-1/2">
              {shown.map(({ hub, name }) => (
                <HubLink
                  key={hub.hub}
                  hub={hub}
                  name={name}
                  origin={origin}
                  src={src}
                  decorative={small}
                />
              ))}
            </div>
          </div>
        </div>
        {small ? <ScrollCue label={t("home.scrollCue")} /> : null}
      </div>
      {small ? (
        <RegionList heading={t("home.allRegions")} className="px-2.5 pt-5 pb-20" items={places} />
      ) : null}
    </nav>
  );
}

// Fades at both sides and a caption: the map is wider than a phone and scrolls.
function ScrollCue(props: { readonly label: string }): ReactNode {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0">
      <div className="absolute inset-y-0 left-0 w-8 bg-linear-to-r from-w3-screen to-transparent" />
      <div className="absolute inset-y-0 right-0 w-8 bg-linear-to-l from-w3-screen to-transparent" />
      <p
        className={`${HINT_LABEL} absolute inset-x-0 bottom-0 bg-w3-panel-solid px-2.5 py-1.5 text-center`}
      >
        {props.label}
      </p>
    </div>
  );
}

function RegionList(props: {
  readonly heading: string;
  readonly className: string;
  readonly items: ReadonlyArray<WorldPlace>;
}): ReactNode {
  const heading = useId();
  return (
    <div className={props.className}>
      <h2 id={heading} className={`${HINT_LABEL} mb-2.5`}>
        {props.heading}
      </h2>
      <ul aria-labelledby={heading} className="flex flex-col items-start gap-2.5">
        {props.items.map((item) => (
          <li key={item.key}>
            <Button
              render={
                <Link
                  to="/$region"
                  params={{ region: item.region }}
                  search={item.hub?.camera ?? {}}
                />
              }
              className={TEXT_BUTTON}
            >
              {item.name}
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// The game shows a hub's icon at its "active" frame under the pointer (updateAreaSelection); focus does
// too. On a phone the list under the map names the hubs, so the map's links are for the pointer only.
function HubLink(props: {
  readonly hub: WorldHub;
  readonly name: string;
  readonly origin: readonly [number, number];
  readonly src: (art: WorldArt) => string;
  readonly decorative: boolean;
}): ReactNode {
  const { hub, origin, src } = props;
  const [x, y, width] = hub.rest.box;
  const [labelX, labelY, labelWidth] = hub.label.box;
  const link = <Link to="/$region" params={{ region: hub.region }} search={hub.camera ?? {}} />;
  const content = (
    <>
      <img
        alt=""
        aria-hidden="true"
        src={src(hub.rest)}
        className="block size-full max-w-none will-change-transform group-hover:invisible group-focus-visible:invisible"
      />
      <img
        alt=""
        aria-hidden="true"
        src={src(hub.hover)}
        className="invisible absolute block max-w-none will-change-transform group-hover:visible group-focus-visible:visible"
        style={placed(hub.hover.box, [x, y])}
      />
      <span
        className="w3-world-label absolute"
        style={{
          top: stagePx(labelY - y),
          fontSize: stagePx(hub.label.size),
          ...(hub.label.align === "left"
            ? { left: stagePx(labelX - x) }
            : { right: stagePx(x + width - (labelX + labelWidth)) }),
        }}
      >
        {props.name}
      </span>
    </>
  );
  const className = "group absolute block";
  const style = placed(hub.rest.box, origin);
  return props.decorative ? (
    <Link
      to="/$region"
      params={{ region: hub.region }}
      search={hub.camera ?? {}}
      aria-hidden="true"
      tabIndex={-1}
      data-hub={hub.hub}
      className={className}
      style={style}
    >
      {content}
    </Link>
  ) : (
    <Button render={link} data-hub={hub.hub} className={className} style={style}>
      {content}
    </Button>
  );
}
