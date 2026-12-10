import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Button } from "@ui-sdk/react/button";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@ui-sdk/react/hover-card";
import {
  type CSSProperties,
  type ReactNode,
  use,
  useId,
  useState,
  useSyncExternalStore,
} from "react";
import { useTranslation } from "react-i18next";
import {
  featuredContainersAtom,
  featuresAtom,
  questsAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import { regionName, textOf } from "../data/names.ts";
import { type RegionSummary, type Tally, regionSummary } from "../data/region-summary.ts";
import type { AtlasEntry, StringsFile, WorldArt, WorldHub, WorldViewFile } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { HINT_LABEL, PANEL, TEXT_BUTTON } from "./classes.ts";
import { GameSymbol, GameUiContext, artFile, usePixelRatio } from "./gameUi.tsx";
import "./world-view.css";

declare module "react" {
  interface CSSProperties {
    "--u"?: string;
  }
}

type Box = readonly [number, number, number, number];
type Region = AtlasEntry["regions"][number];
interface Shown {
  readonly hub: WorldHub;
  readonly name: string;
}

// Stage px above and below the icons, and round a label for its shadow (docs/ui.md section 6.16).
const ROOM = 24;
const LABEL_SHADOW = 8;
// The labels' readable minimum and the window's side gutter, in rem (docs/ui.md section 6.16).
const LABEL_MIN = 0.875;
const GUTTER = 0.625;
// Room above the stage for the hint, from Tailwind's sm.
const HINT_ROOM = 3;
// A label's width per px of type before it is measured: the game's font sets about 0.45 em a letter.
const LETTER = 0.45;
// Docs/ui.md section 8: the cluster card's delays.
const CARD_DELAY = 350;
const CARD_CLOSE_DELAY = 300;
// Tailwind's sm: below it the labels no longer fit at their minimum, so the map is a list as well.
const SMALL = "(max-width: 39.99rem)";

const subscribeSmall = (change: () => void): (() => void) => {
  const query = matchMedia(SMALL);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
const isSmall = (): boolean => matchMedia(SMALL).matches;

const stagePx = (value: number): string => `calc(${value} * var(--u))`;

// A box placed from `origin`, both in stage px.
const placed = (box: Box, origin: readonly [number, number]): CSSProperties => ({
  left: stagePx(box[0] - origin[0]),
  top: stagePx(box[1] - origin[1]),
  width: stagePx(box[2]),
  height: stagePx(box[3]),
});

interface Fit {
  readonly origin: readonly [number, number];
  readonly u: string;
}

// One stage px in CSS px: the largest that keeps every icon and label in the window, each label
// at least LABEL_MIN tall. `widths` is each label's width per px of type (docs/ui.md section 6.16).
function fit(
  shown: ReadonlyArray<Shown>,
  widths: ReadonlyMap<string, number>,
  labelled: boolean,
): Fit {
  const icons = shown.map(({ hub }) => hub.rest.box);
  const top = Math.min(...icons.map(([, y]) => y)) - ROOM;
  const bottom = Math.max(...icons.map(([, y, , height]) => y + height)) + ROOM;
  const parts = shown.map(({ hub, name }) => {
    const [x, , width] = hub.rest.box;
    const [labelX, , labelWidth] = hub.label.box;
    const perPx = widths.get(hub.hub) ?? name.length * LETTER;
    const reach = perPx * hub.label.size + LABEL_SHADOW;
    const rightward = hub.label.align === "left";
    const fixed = rightward ? labelX : labelX + labelWidth;
    return {
      icon: [x, x + width] as const,
      label: labelled ? { fixed, rightward, perPx, size: hub.label.size, reach } : undefined,
    };
  });
  const ends = parts.flatMap(({ icon, label }) => [
    ...icon,
    ...(label === undefined ? [] : [label.fixed + (label.rightward ? label.reach : -label.reach)]),
  ]);
  const origin = [(Math.min(...ends) + Math.max(...ends)) / 2, (top + bottom) / 2] as const;
  const half = `(50cqw - ${GUTTER}rem)`;
  // A label grows with the stage, and from LABEL_MIN only away from its fixed end.
  const limits = parts.flatMap(({ icon, label }) => {
    const reach = Math.max(origin[0] - icon[0], icon[1] - origin[0]);
    const own = `calc(${half} / ${reach})`;
    if (label === undefined) return [own];
    const away =
      (label.rightward ? label.fixed - origin[0] : origin[0] - label.fixed) + LABEL_SHADOW;
    const grown = away + label.perPx * label.size;
    return [
      own,
      ...(grown > 0 ? [`calc(${half} / ${grown})`] : []),
      ...(away > 0 ? [`calc((${half} - ${label.perPx * LABEL_MIN}rem) / ${away})`] : []),
    ];
  });
  const room = labelled ? `${HINT_ROOM}rem` : "0rem";
  return {
    origin,
    u: `min(calc((100cqh - ${room}) / ${bottom - top}), ${limits.join(", ")})`,
  };
}

// Each label's width per px of type, measured whenever a label resizes, as when the font arrives.
function useLabelWidths(): readonly [
  ReadonlyMap<string, number>,
  (node: HTMLElement | null) => (() => void) | undefined,
] {
  const [widths, setWidths] = useState<ReadonlyMap<string, number>>(new Map());
  const measure = (node: HTMLElement | null) => {
    if (node === null) return undefined;
    const labels = [...node.querySelectorAll<HTMLElement>("[data-label]")];
    const observer = new ResizeObserver(() => {
      const next = new Map<string, number>();
      for (const label of labels) {
        const size = Number.parseFloat(getComputedStyle(label).fontSize);
        const { width } = label.getBoundingClientRect();
        if (width > 0 && size > 0) next.set(label.dataset["label"] ?? "", width / size);
      }
      setWidths((current) =>
        next.size === current.size &&
        [...next].every(([hub, value]) => Math.abs((current.get(hub) ?? 0) - value) < 0.01)
          ? current
          : next,
      );
    });
    for (const label of labels) observer.observe(label);
    return () => observer.disconnect();
  };
  return [widths, measure];
}

export function WorldView(props: {
  readonly file: WorldViewFile;
  readonly regions: ReadonlyArray<Region>;
  readonly strings: StringsFile | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const ratio = usePixelRatio();
  const small = useSyncExternalStore(subscribeSmall, isSmall);
  const [widths, measure] = useLabelWidths();
  const [openHub, setOpened] = useState<string | undefined>(undefined);
  const { file, regions, strings } = props;
  // Top to bottom, so the tab order follows the map.
  const shown = file.hubs
    .flatMap((hub) => {
      const region = regions.find((candidate) => candidate.id === hub.region);
      return region === undefined
        ? []
        : [{ hub, name: textOf(strings, hub.nameStringId) ?? regionName(region, strings) }];
    })
    .toSorted((a, b) => a.hub.rest.box[1] - b.hub.rest.box[1]);
  const others = regions.filter((region) => !shown.some(({ hub }) => hub.region === region.id));
  const { origin, u } = fit(shown, widths, !small);
  const src = (art: WorldArt): string => `${import.meta.env.BASE_URL}${artFile(art.files, ratio)}`;
  const regionOf = (hub: WorldHub): Region | undefined =>
    regions.find((region) => region.id === hub.region);
  const opened = shown.find(({ hub }) => hub.hub === openHub);
  const summary = useSummary(opened === undefined ? undefined : regionOf(opened.hub));
  return (
    <nav
      aria-label={t("home.regions")}
      className="fixed inset-0 flex flex-col max-sm:overflow-y-auto"
    >
      {/* First in the tab order, as it is first at the top left. */}
      {small || others.length === 0 ? null : (
        <RegionList
          heading={t("home.otherRegions")}
          className="absolute top-2.5 left-2.5 z-20 lg:left-15"
          items={others.map((region) => ({
            key: region.id,
            region: region.id,
            camera: undefined,
            name: regionName(region, strings),
          }))}
        />
      )}
      <p
        className={`${HINT_LABEL} pointer-events-none px-2.5 pt-2.5 text-center sm:absolute sm:inset-x-0 sm:top-0 sm:z-10`}
      >
        {t("home.hint")}
      </p>
      <div
        className="w3-world relative shrink-0 overflow-clip max-sm:max-h-[75svh] sm:min-h-0 sm:flex-1"
        style={small ? { aspectRatio: aspectOf(shown) } : undefined}
      >
        <div className="absolute inset-0" style={{ "--u": u }}>
          {/* Clipped to the window: the painting is larger than any of it. */}
          <div className="absolute inset-0 overflow-clip">
            <div className={`absolute left-1/2 ${small ? "top-1/2" : "top-[calc(50%+1.5rem)]"}`}>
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
          <div
            // A new layer for the other layout, so the measure observes the labels it draws.
            key={small ? "list" : "map"}
            ref={measure}
            className={`absolute left-1/2 ${small ? "top-1/2" : "top-[calc(50%+1.5rem)]"}`}
          >
            {shown.map((each) => (
              <HubLink
                key={each.hub.hub}
                shown={each}
                origin={origin}
                src={src}
                decorative={small}
                onOpenChange={(open) =>
                  setOpened((current) =>
                    open ? each.hub.hub : current === each.hub.hub ? undefined : current,
                  )
                }
                card={
                  <RegionCard
                    name={each.name}
                    sharing={shown.flatMap(({ hub, name }) =>
                      hub.region === each.hub.region && hub !== each.hub ? [name] : [],
                    )}
                    summary={openHub === each.hub.hub ? summary : undefined}
                  />
                }
              />
            ))}
          </div>
        </div>
      </div>
      {small ? null : (
        <p role="status" className="sr-only">
          {opened === undefined ? "" : announcement(t, i18n.language, opened.name, summary)}
        </p>
      )}
      {small ? (
        <RegionList
          heading={t("home.allRegions")}
          className="px-2.5 pt-5 pb-20"
          items={[
            ...shown.map(({ hub, name }) => ({
              key: hub.hub,
              region: hub.region,
              camera: hub.camera,
              name,
            })),
            ...others.map((region) => ({
              key: region.id,
              region: region.id,
              camera: undefined,
              name: regionName(region, strings),
            })),
          ]}
        />
      ) : null}
    </nav>
  );
}

// A phone's map is as tall as its icons need at the window's width.
function aspectOf(shown: ReadonlyArray<Shown>): string {
  const icons = shown.map(({ hub }) => hub.rest.box);
  const left = Math.min(...icons.map(([x]) => x));
  const right = Math.max(...icons.map(([x, , width]) => x + width));
  const top = Math.min(...icons.map(([, y]) => y));
  const bottom = Math.max(...icons.map(([, y, , height]) => y + height));
  return `${right - left + 2 * ROOM} / ${bottom - top + 2 * ROOM}`;
}

// The hub and its label together, so the card never covers either.
function hubRect(hub: WorldHub): DOMRect {
  const link = document.querySelector(`[data-hub="${hub.hub}"]`);
  if (link === null) return new DOMRect();
  const boxes = [link, ...link.querySelectorAll("[data-label]")].map((each) =>
    each.getBoundingClientRect(),
  );
  const left = Math.min(...boxes.map((box) => box.left));
  const top = Math.min(...boxes.map((box) => box.top));
  return new DOMRect(
    left,
    top,
    Math.max(...boxes.map((box) => box.right)) - left,
    Math.max(...boxes.map((box) => box.bottom)) - top,
  );
}

function useSummary(region: Region | undefined): RegionSummary | undefined {
  const id = region?.id;
  const open = id !== undefined;
  const placeholder = id ?? ("" as Region["id"]);
  const features = successOf(useOptionalDataAtom(open, featuresAtom(placeholder)));
  const quests = successOf(useOptionalDataAtom(open, questsAtom(placeholder)));
  const featured = useOptionalDataAtom(open, featuredContainersAtom(placeholder));
  const progress = useAtomValue(progressAtom);
  if (features === undefined || quests === undefined || featured._tag === "Initial") {
    return undefined;
  }
  return regionSummary(features, quests, successOf(featured), progress);
}

type Translate = ReturnType<typeof useTranslation>["t"];

const tallyText = (t: Translate, language: string, tally: Tally): string =>
  tally.found === 0
    ? formatNumber(tally.total, language)
    : t("progress.foundDescription", {
        found: formatNumber(tally.found, language),
        total: formatNumber(tally.total, language),
      });

function announcement(
  t: Translate,
  language: string,
  name: string,
  summary: RegionSummary | undefined,
): string {
  if (summary === undefined) return name;
  return t("home.card.announcement", {
    name,
    places: tallyText(t, language, summary.places),
    quests: tallyText(t, language, summary.quests),
  });
}

// The game's map tooltip (docs/ui.md section 6.8): the title on its band, then the region's counts.
function RegionCard(props: {
  readonly name: string;
  readonly sharing: ReadonlyArray<string>;
  readonly summary: RegionSummary | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const band = use(GameUiContext)?.symbols.get("tooltipDelimiter");
  const rows = [
    { key: "places", label: t("home.card.places"), tally: props.summary?.places },
    { key: "quests", label: t("home.card.quests"), tally: props.summary?.quests },
  ];
  return (
    <div className={`${PANEL} w-72 max-w-[calc(100vw-2*--spacing(2.5))] pb-3`}>
      <div className="relative">
        {band === undefined ? null : (
          <div
            className="pointer-events-none absolute right-px -bottom-2.25 left-0.5"
            style={{ height: band.height }}
          >
            <GameSymbol name="tooltipDelimiter" className="h-full w-full" />
          </div>
        )}
        <p className="relative px-3.5 pt-2.25 text-center leading-w3-card! text-w3-title w3-type-title">
          {props.name}
        </p>
      </div>
      {props.sharing.length === 0 ? null : (
        <p className="mt-4 px-3.5 text-center text-w3-sub w3-type-counter">
          {t("home.card.shared", {
            names: new Intl.ListFormat(i18n.language).format(props.sharing),
          })}
        </p>
      )}
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-3.5 [p+&]:mt-2">
        {rows.map((row) => (
          <div key={row.key} className="contents">
            <dt className="text-w3-body w3-type-body">{row.label}</dt>
            <dd className="text-right text-w3-title tabular-nums w3-type-body">
              {row.tally === undefined ? t("loading") : tallyText(t, i18n.language, row.tally)}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function RegionList(props: {
  readonly heading: string;
  readonly className: string;
  readonly items: ReadonlyArray<{
    readonly key: string;
    readonly region: Region["id"];
    readonly camera: WorldHub["camera"];
    readonly name: string;
  }>;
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
                <Link to="/$region" params={{ region: item.region }} search={item.camera ?? {}} />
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

// The game brightens a hub's icon under the pointer (updateAreaSelection); the atlas does it with
// CSS on the resting icon (world-view.css). On a phone the list under the map names the hubs, so
// the map's links are for the pointer only.
function HubLink(props: {
  readonly shown: Shown;
  readonly origin: readonly [number, number];
  readonly src: (art: WorldArt) => string;
  readonly decorative: boolean;
  readonly card: ReactNode;
  readonly onOpenChange: (open: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  const { shown, origin, src } = props;
  const { hub } = shown;
  const [x, y, width] = hub.rest.box;
  const [labelX, labelY, labelWidth] = hub.label.box;
  const content = (
    <>
      <img
        alt=""
        aria-hidden="true"
        src={src(hub.rest)}
        className="w3-world-icon block size-full max-w-none"
      />
      {props.decorative ? null : (
        <span
          data-label={hub.hub}
          className="w3-world-label absolute"
          style={{
            top: stagePx(labelY - y),
            fontSize: `max(${stagePx(hub.label.size)}, ${LABEL_MIN}rem)`,
            ...(hub.label.align === "left"
              ? { left: stagePx(labelX - x) }
              : { right: stagePx(x + width - (labelX + labelWidth)) }),
          }}
        >
          {shown.name}
        </span>
      )}
    </>
  );
  const className = "w3-world-hub group absolute block";
  const style = placed(hub.rest.box, origin);
  if (props.decorative) {
    return (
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
    );
  }
  return (
    <HoverCard
      delay={CARD_DELAY}
      closeDelay={CARD_CLOSE_DELAY}
      onOpenChange={(open) => props.onOpenChange(open)}
    >
      <HoverCardTrigger
        render={<Link to="/$region" params={{ region: hub.region }} search={hub.camera ?? {}} />}
        data-hub={hub.hub}
        className={className}
        style={style}
      >
        {content}
      </HoverCardTrigger>
      <HoverCardContent
        aria-label={t("home.card.label", { name: shown.name })}
        side="right"
        sideOffset={12}
        collisionPadding={10}
        anchor={{ getBoundingClientRect: () => hubRect(hub) }}
        className="z-30"
      >
        {props.card}
      </HoverCardContent>
    </HoverCard>
  );
}
