import { revealImage } from "./reveal-image.ts";
import { useRegionIntent } from "./prepare.ts";
import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { Button } from "../components/ui/button.tsx";
import { HoverCard, HoverCardContent, HoverCardTrigger } from "@ui-sdk/react/hover-card";
import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  type RefObject,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { Attribution } from "./Attribution.tsx";
import { useHydrated } from "./hydrated.ts";
import { AsyncResult } from "effect/reactivity";
import {
  featuredContainersAtom,
  featuresAtom,
  questsAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import {
  type GroupTally,
  PIN_GROUPS,
  QUEST_GROUPS,
  completionShare,
  sumTallies,
} from "../data/completion.ts";
import { worldPlaces, type WorldPlace } from "../data/world-places.ts";
import {
  type Tally,
  hasFoundPlaces,
  hasFoundQuests,
  placesTally,
  questsTally,
} from "../data/region-summary.ts";
import { useCompletion, type WorldCompletion } from "../data/useCompletion.ts";
import type {
  AtlasEntry,
  CompletionGroup,
  StringsFile,
  WorldArt,
  WorldHub,
  WorldViewFile,
} from "../data/schema.ts";
import { formatList, formatNumber, formatPercent } from "../i18n/numbers.ts";
import { progressAtom } from "../state/progress-storage.ts";
import { CompletionMeter } from "./CompletionMeter.tsx";
import { SearchBox } from "./SearchBox.tsx";
import { HINT_LABEL, PANEL_GLASS } from "./classes.ts";
import { artFile, usePixelRatio } from "./gameUi.tsx";
import "./world-view.css";

declare module "react" {
  interface CSSProperties {
    "--u"?: string;
    "--world-aspect"?: string;
    "--stage-min"?: string;
    "--h"?: string;
    "--label-left"?: string;
    "--label-top"?: string;
    "--label-width"?: string;
    "--label-height"?: string;
  }
}

type Box = readonly [number, number, number, number];
type Region = AtlasEntry["regions"][number];
type Side = "right" | "left" | "bottom" | "top";
interface Shown {
  readonly hub: WorldHub;
  readonly name: string;
}
// A row of the card: undefined while its file loads, null when the region has none.
type Row = Tally | "unknown" | null | undefined;
interface Summary {
  readonly places: Row;
  readonly quests: Row;
  readonly completion:
    | { readonly total: number; readonly found: number | undefined }
    | null
    | undefined;
}

// Stage px above and below the icons, and round a label for its shadow (docs/ui.md section 6.16).
const ROOM = 24;
const LABEL_SHADOW = 8;
// The labels' readable minimum and the window's side gutter, in rem (docs/ui.md section 6.16).
const LABEL_MIN = 0.875;
const GUTTER = 0.625;
// Room below the stage for the bottom-left attribution (docs/ui.md sections 6.3 and 6.16).
const ATTRIBUTION_ROOM = 2.75;
// The smallest touch target, in rem (docs/ui.md section 10).
const TARGET = 2.75;
// A label's width per px of type before it is measured: the game's font sets about 0.45 em a letter.
const LETTER = 0.45;
// Docs/ui.md section 8: the cluster card's delays.
const CARD_DELAY = 350;
const CARD_CLOSE_DELAY = 300;
// The card's gap to its hub and to the window's edge, in px, and its width and height in rem, the
// height measured with and without the shared line (docs/ui.md section 6.16).
const CARD_OFFSET = 12;
const CARD_PADDING = 10;
const CARD_WIDTH = 18;
const CARD_HEIGHT = { alone: 7.75, sharing: 11 } as const;
// The completion meter under the counts (docs/ui.md section 6.16).
const CARD_COMPLETION = 2.5;
const SIDES: ReadonlyArray<Side> = ["right", "left", "bottom", "top"];
// The painting and its eight neighbours, each mirrored across the edge it shares with it.
const COLUMNS = [
  ["-left-full", "-scale-x-100"],
  ["left-0", ""],
  ["left-full", "-scale-x-100"],
] as const;
const ROWS = [
  ["-top-full", "-scale-y-100"],
  ["top-0", ""],
  ["top-full", "-scale-y-100"],
] as const;
const MIRRORS = COLUMNS.flatMap(([left, flipX]) =>
  ROWS.map(([top, flipY]) => `${left} ${top} ${flipX} ${flipY}`),
);
// Tailwind's sm: below it the labels no longer fit at their minimum, so the map is a list as well.
const SMALL = "(max-width: 39.99rem)";

const subscribeSmall = (change: () => void): (() => void) => {
  const query = matchMedia(SMALL);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
const isSmall = (): boolean => matchMedia(SMALL).matches;

const stagePx = (value: number): string => `calc(${value} * var(--u))`;

export { worldPlaces, type WorldPlace };

// A box placed from `origin`, both in stage px.
const placed = (box: Box, origin: readonly [number, number]): CSSProperties => ({
  left: stagePx(box[0] - origin[0]),
  top: stagePx(box[1] - origin[1]),
  width: stagePx(box[2]),
  height: stagePx(box[3]),
});

// Each hub's link: its icon's box, cut at the middle of any overlap with another's, so a tap lands
// on one hub only. The icon's shadow padding overlaps its neighbours' (docs/ui.md section 6.16).
function hitBoxes(shown: ReadonlyArray<Shown>): ReadonlyMap<string, Box> {
  const boxes = shown.map(({ hub }): [number, number, number, number] => [...hub.rest.box]);
  for (const [at, a] of boxes.entries()) {
    for (const b of boxes.slice(at + 1)) {
      const overlap = [0, 1].map(
        (axis) =>
          Math.min(a[axis]! + a[axis + 2]!, b[axis]! + b[axis + 2]!) - Math.max(a[axis]!, b[axis]!),
      );
      if (overlap.some((length) => length <= 0)) continue;
      const axis = overlap[0]! < overlap[1]! ? 0 : 1;
      const [first, second] =
        a[axis]! + a[axis + 2]! / 2 <= b[axis]! + b[axis + 2]! / 2 ? [a, b] : [b, a];
      const cut = (second[axis]! + first[axis]! + first[axis + 2]!) / 2;
      second[axis + 2] = second[axis]! + second[axis + 2]! - cut;
      second[axis] = cut;
      first[axis + 2] = cut - first[axis]!;
    }
  }
  return new Map(shown.map(({ hub }, at) => [hub.hub, boxes[at] ?? hub.rest.box]));
}

interface Fit {
  readonly origin: readonly [number, number];
  readonly u: string;
  readonly height: string;
  readonly minHeight: string;
  readonly footer: string;
  readonly left: string;
  readonly top: string;
}

const scaled = (value: number): string => `(${value} * var(--u))`;

// CSS clamp() lets `low` win where it passes `high`.
const keep = (low: string, preferred: string, high: string): string =>
  `clamp(${low}, ${preferred}, ${high})`;

// One stage px in CSS px and the layers' place: every hub inside, labels at least LABEL_MIN, hubs
// at least TARGET, and the painting centred as far as the hubs allow (docs/ui.md section 6.16).
function fit(
  shown: ReadonlyArray<Shown>,
  hits: ReadonlyMap<string, Box>,
  painting: Box,
  widths: ReadonlyMap<string, number>,
  labelled: boolean,
): Fit {
  const icons = shown.map(({ hub }) => hub.rest.box);
  const iconTop = Math.min(...icons.map(([, y]) => y));
  const top = labelled
    ? Math.min(iconTop, ...shown.map(({ hub }) => hub.label.box[1]))
    : iconTop - ROOM;
  const iconBottom = Math.max(...icons.map(([, y, , height]) => y + height));
  const bottom = iconBottom + ROOM;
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
  const middle = (Math.min(...ends) + Math.max(...ends)) / 2;
  const half = `(50cqw - ${GUTTER}rem)`;
  // A label grows with the stage, and from LABEL_MIN only away from its fixed end.
  const limits = parts.flatMap(({ icon, label }) => {
    const reach = Math.max(middle - icon[0], icon[1] - middle);
    const own = `calc(${half} / ${reach})`;
    if (label === undefined) return [own];
    const away = (label.rightward ? label.fixed - middle : middle - label.fixed) + LABEL_SHADOW;
    const grown = away + label.perPx * label.size;
    return [
      own,
      ...(grown > 0 ? [`calc(${half} / ${grown})`] : []),
      ...(away > 0 ? [`calc((${half} - ${label.perPx * LABEL_MIN}rem) / ${away})`] : []),
    ];
  });
  const footer = labelled ? `var(--w3-touch-attribution-room, ${ATTRIBUTION_ROOM}rem)` : "0rem";
  const smallest = Math.min(
    ...[...hits.values()].flatMap(([, , width, height]) => [width, height]),
  );
  // Keep at least ROOM*u or the attribution's height below the lowest hub without double-counting.
  const heightFit = labelled
    ? `min(calc(100cqh / ${bottom - top}), calc((100cqh - ${footer}) / ${iconBottom - top}))`
    : `calc(100cqh / ${bottom - top})`;
  const floor = `calc(${TARGET}rem / ${smallest})`;
  const u = `min(max(${heightFit}, ${floor}), ${limits.join(", ")})`;
  const [px, py, pw, ph] = painting;
  const origin = [px + pw / 2, py + ph / 2] as const;
  const spans = parts.flatMap(({ icon, label }) => {
    const iconSpan = [scaled(icon[0] - origin[0]), scaled(icon[1] - origin[0])] as const;
    if (label === undefined) return [iconSpan];
    const near = label.fixed - origin[0];
    const text = `${label.perPx} * max(${scaled(label.size)}, ${LABEL_MIN}rem)`;
    return [
      iconSpan,
      label.rightward
        ? ([scaled(near - LABEL_SHADOW), `(${scaled(near + LABEL_SHADOW)} + ${text})`] as const)
        : ([`(${scaled(near - LABEL_SHADOW)} - ${text})`, scaled(near + LABEL_SHADOW)] as const),
    ];
  });
  const left = keep(
    `max(${spans.map(([low]) => `calc(${GUTTER}rem - ${low})`).join(", ")})`,
    "50cqw",
    `min(${spans.map(([, high]) => `calc(100cqw - ${GUTTER}rem - ${high})`).join(", ")})`,
  );
  const lowBottom = labelled
    ? `min(calc(var(--h) - ${scaled(bottom - origin[1])}), calc(var(--h) - ${footer} - ${scaled(iconBottom - origin[1])}))`
    : `calc(var(--h) - ${scaled(bottom - origin[1])})`;
  const topEdge = keep(stagePx(origin[1] - top), "calc(var(--h) / 2)", lowBottom);
  return {
    origin,
    footer,
    u,
    minHeight: `max(calc(${bottom - top} * ${floor}), calc(${iconBottom - top} * ${floor} + ${footer}))`,
    height: labelled ? "100cqh" : `max(100cqh, ${scaled(bottom - top)})`,
    left,
    top: topEdge,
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
    const read = () => {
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
    };
    // The first ResizeObserver notification can arrive after the browser paints the estimated fit.
    read();
    const observer = new ResizeObserver(read);
    for (const label of labels) observer.observe(label);
    return () => observer.disconnect();
  };
  return [widths, measure];
}

// The CSS fit does not know the Other regions list, so after layout the painting and its hubs move
// right just far enough that no hub or label lies under the list, within the right gutter.
function useClearOfList(
  list: RefObject<HTMLElement | null>,
  stage: RefObject<HTMLElement | null>,
  listed: boolean,
): number {
  // In rem, as the rest of the stage's geometry.
  const [nudge, setNudge] = useState(0);
  useLayoutEffect(() => {
    const panel = list.current;
    const frame = stage.current;
    if (!listed || panel === null || frame === null) return undefined;
    const clear = () =>
      setNudge((current) => {
        const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
        const shift = current * rem;
        const gutter = GUTTER * rem;
        const box = panel.getBoundingClientRect();
        const parts = [...frame.querySelectorAll("[data-hub], [data-hub] img, [data-label]")].map(
          (part) => part.getBoundingClientRect(),
        );
        if (parts.length === 0) return current;
        const beside = parts.filter((part) => part.top < box.bottom && part.bottom > box.top);
        const need = Math.max(0, ...beside.map((part) => box.right + gutter - (part.left - shift)));
        const room =
          frame.getBoundingClientRect().right -
          gutter -
          Math.max(...parts.map((part) => part.right - shift));
        const next = Math.max(0, Math.min(need, room));
        return Math.abs(next - shift) < 0.5 ? current : next / rem;
      });
    clear();
    const observer = new ResizeObserver(clear);
    observer.observe(panel);
    observer.observe(frame);
    // A label grows with the stage's scale even where the window keeps its size.
    for (const label of frame.querySelectorAll("[data-label]")) observer.observe(label);
    return () => observer.disconnect();
  }, [list, stage, listed]);
  return listed ? nudge : 0;
}

export function WorldView(props: {
  readonly file: WorldViewFile;
  readonly regions: ReadonlyArray<Region>;
  readonly strings: StringsFile | undefined;
  // The home page's text, below the regions: under the stage, or under a phone's region list.
  readonly guide?: ReactNode;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const ratio = usePixelRatio();
  const hydrated = useHydrated();
  const small = useSyncExternalStore(subscribeSmall, isSmall, () => false);
  const frame = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = frame.current;
    if (small && node !== null) node.scrollTop = (node.scrollHeight - node.clientHeight) / 2;
  }, [small]);
  const [widths, measure] = useLabelWidths();
  const [card, setCard] = useState<{ readonly hub: string; readonly side: Side } | undefined>(
    undefined,
  );
  const { file, regions, strings } = props;
  const completion = useCompletion();
  const tallies = completion.status === "ready" ? completion.tallies : undefined;
  const game = tallies === undefined ? undefined : sumTallies([...tallies.values()].flat());
  const places = worldPlaces(file.hubs, regions, strings);
  const shown = places.flatMap(({ hub, name }): Array<Shown> =>
    hub === undefined ? [] : [{ hub, name }],
  );
  const others = places.filter(({ hub }) => hub === undefined);
  const hits = hitBoxes(shown);
  const stage = fit(shown, hits, file.backdrop.box, widths, !small);
  const othersList = useRef<HTMLDivElement>(null);
  const nudge = useClearOfList(othersList, frame, hydrated && !small && others.length > 0);
  const layerLeft = nudge === 0 ? stage.left : `calc(${stage.left} + ${nudge}rem)`;
  const src = (art: WorldArt): string => `${import.meta.env.BASE_URL}${artFile(art.files, ratio)}`;
  const opened = shown.find(({ hub }) => hub.hub === card?.hub);
  const summary = useSummary(opened?.hub, completion);
  const sharingOf = (each: Shown): ReadonlyArray<string> =>
    shown.flatMap(({ hub, name }) =>
      hub.region === each.hub.region && hub !== each.hub ? [name] : [],
    );
  return (
    <nav
      aria-label={t("home.regions")}
      style={{ scrollPaddingBottom: stage.footer }}
      className="w3-world flex flex-col sm:fixed sm:inset-0 sm:overflow-x-hidden sm:overflow-y-auto"
    >
      <div className="max-sm:contents sm:relative sm:flex sm:min-h-full sm:shrink-0 sm:flex-col sm:overflow-clip">
        {/* The prerender and the margins beyond the fitted painting share one full-bleed backdrop. */}
        <img
          alt=""
          aria-hidden="true"
          src={src(file.backdrop)}
          fetchPriority="high"
          className="absolute inset-0 size-full object-cover brightness-50 blur-xl max-sm:hidden"
        />
        {/* The header sizes the space above the hubs. The painting reaches behind both rows. */}
        <div className="max-sm:contents sm:flex sm:shrink-0 sm:items-start sm:pb-2 sm:rtl:flex-row-reverse">
          <div className="relative z-30 shrink-0 px-2.5 pt-2.5 sm:w-82.5 sm:pr-0 lg:ml-12.5">
            <SearchBox />
          </div>
          {/* Next in the tab order, as it is next at the top left. */}
          {!hydrated || small || others.length === 0 ? null : (
            <RegionList
              heading={t("home.otherRegions")}
              note={t("home.otherRegionsNote")}
              ref={othersList}
              className="absolute top-18 left-0.5 z-20 max-h-w3-world-list max-w-84 overflow-y-auto p-2 w3-scroll w3-glass lg:left-13"
              items={others}
              completion={completion}
            />
          )}
          <div className="pointer-events-none pt-2.5 text-center max-sm:px-2.5 sm:z-10 sm:min-w-0 sm:flex-1">
            {/* Glass keeps the intro readable over bright art (docs/ui.md section 6.16, Intro glass). */}
            <div className="sm:mx-auto sm:-mb-2 sm:w-fit sm:max-w-full sm:px-2.5 sm:pb-2 sm:w3-glass">
              <p className="text-w3-title uppercase w3-type-header w3-glow">{t("app.title")}</p>
              <p className={`w3-world-hint ${HINT_LABEL}`}>{t("home.intro")}</p>
              {completion.status === "loading" ? (
                <MeterSpace />
              ) : game === undefined || game.total === 0 ? null : (
                <CompletionMeter
                  label={t("completion.gameMeter")}
                  caption={t("completion.game")}
                  found={game.found}
                  total={game.total}
                  className="mx-auto mt-1 w-full max-w-72"
                />
              )}
            </div>
          </div>
        </div>
        {/* Only a window too short for TARGET-sized hubs scrolls, and only up and down. */}
        <div
          ref={frame}
          className="w3-world-stage relative max-sm:aspect-(--world-aspect) max-sm:max-h-[75svh] max-sm:overflow-x-hidden max-sm:overflow-y-auto sm:min-h-(--stage-min) sm:flex-1"
          style={{ "--world-aspect": aspectOf(shown), "--stage-min": stage.minHeight }}
        >
          {hydrated ? (
            <div
              className="relative max-sm:overflow-clip"
              style={{ "--u": stage.u, "--h": stage.height, height: "var(--h)" }}
            >
              <div className="absolute" style={{ left: layerLeft, top: stage.top }}>
                {/* Mirrored copies continue the painting past its edges, so no band shows beside or
                    above it (docs/ui.md section 6.16, Extension). */}
                <div
                  data-world-extension
                  aria-hidden="true"
                  className="absolute blur-md max-sm:hidden"
                  style={placed(file.backdrop.box, stage.origin)}
                >
                  {MIRRORS.map((place) => (
                    <img
                      key={place}
                      decoding="async"
                      alt=""
                      src={src(file.backdrop)}
                      className={`absolute block size-full max-w-none ${place}`}
                    />
                  ))}
                </div>
                <div
                  className="w3-world-painting absolute"
                  style={placed(file.backdrop.box, stage.origin)}
                >
                  <img
                    ref={revealImage}
                    decoding="async"
                    alt=""
                    aria-hidden="true"
                    src={src(file.backdrop)}
                    className="block size-full"
                  />
                </div>
              </div>
              <div
                // A new layer for the other layout, so the measure observes the labels it draws.
                key={small ? "list" : "map"}
                ref={measure}
                className="absolute"
                style={{ left: layerLeft, top: stage.top }}
              >
                {shown.map((each) => (
                  <HubLink
                    key={each.hub.hub}
                    shown={each}
                    hit={hits.get(each.hub.hub) ?? each.hub.rest.box}
                    origin={stage.origin}
                    src={src}
                    decorative={small}
                    open={card?.hub === each.hub.hub}
                    side={card?.hub === each.hub.hub ? card.side : "right"}
                    onOpenChange={(open) =>
                      setCard((current) =>
                        open
                          ? {
                              hub: each.hub.hub,
                              side: cardSide(
                                each.hub.hub,
                                shown.map(({ hub }) => hub.hub),
                                sharingOf(each).length > 0,
                                completion.status !== "absent",
                              ),
                            }
                          : current?.hub === each.hub.hub
                            ? undefined
                            : current,
                      )
                    }
                    labelEms={widths.get(each.hub.hub)}
                    card={
                      <RegionCard
                        region={each.hub.region}
                        name={each.name}
                        sharing={sharingOf(each)}
                        summary={card?.hub === each.hub.hub ? summary : undefined}
                      />
                    }
                  />
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
      {small ? null : (
        <p role="status" className="sr-only">
          {opened === undefined || summary === undefined
            ? ""
            : announcement(t, i18n.language, opened.name, summary)}
        </p>
      )}
      {/* The list scrolls, so it ends with the attribution rather than passing under it. */}
      {small || !hydrated ? (
        <div className={hydrated ? "contents" : "contents sm:hidden"}>
          <RegionList
            heading={t("home.allRegions")}
            className="px-2.5 pt-5"
            items={places}
            completion={completion}
          />
        </div>
      ) : null}
      {props.guide}
      {small || !hydrated ? (
        <div className={hydrated ? "contents" : "contents sm:hidden"}>
          <Attribution data-world-list className="m-2.5 self-start" />
        </div>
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

// The hub's link, icon and label together, so the card never covers any of them.
function hubRect(hub: string): DOMRect {
  const link = document.querySelector(`[data-hub="${hub}"]`);
  if (link === null) return new DOMRect();
  const boxes = [link, ...link.querySelectorAll("img, [data-label]")].map((each) =>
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

const overlapArea = (a: DOMRect, b: DOMRect): number =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

// The side whose card covers the least of the other hubs, among those with room for it, as the
// card shifts along its side to stay in the window. The first side wins a tie.
function cardSide(
  hub: string,
  hubs: ReadonlyArray<string>,
  sharing: boolean,
  completed: boolean,
): Side {
  const anchor = hubRect(hub);
  const others = hubs.filter((other) => other !== hub).map(hubRect);
  const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
  const width = Math.min(CARD_WIDTH * rem, innerWidth - 2 * CARD_PADDING);
  const height =
    ((sharing ? CARD_HEIGHT.sharing : CARD_HEIGHT.alone) + (completed ? CARD_COMPLETION : 0)) * rem;
  const bottomPadding = Math.max(CARD_PADDING, ATTRIBUTION_ROOM * rem);
  const along = (start: number, size: number, room: number, endPadding = CARD_PADDING): number =>
    Math.min(Math.max(start, CARD_PADDING), room - endPadding - size);
  const rectOf = (side: Side): DOMRect | undefined => {
    const x =
      side === "right"
        ? anchor.right + CARD_OFFSET
        : side === "left"
          ? anchor.left - CARD_OFFSET - width
          : along(anchor.left + anchor.width / 2 - width / 2, width, innerWidth);
    const y =
      side === "bottom"
        ? anchor.bottom + CARD_OFFSET
        : side === "top"
          ? anchor.top - CARD_OFFSET - height
          : along(anchor.top + anchor.height / 2 - height / 2, height, innerHeight, bottomPadding);
    const fits =
      x >= CARD_PADDING &&
      y >= CARD_PADDING &&
      x + width <= innerWidth - CARD_PADDING &&
      y + height <= innerHeight - bottomPadding;
    return fits ? new DOMRect(x, y, width, height) : undefined;
  };
  const covered = (side: Side): number => {
    const rect = rectOf(side);
    return rect === undefined
      ? Number.POSITIVE_INFINITY
      : others.reduce((sum, other) => sum + overlapArea(rect, other), 0);
  };
  return SIDES.reduce((best, side) => (covered(side) < covered(best) ? side : best));
}

// The completion files count the card without any region file. Without them, the totals come with
// the world view and a region's files load only to count what is found in it.
function useSummary(hub: WorldHub | undefined, completion: WorldCompletion): Summary | undefined {
  const progress = useAtomValue(progressAtom);
  const region = hub?.region ?? ("" as Region["id"]);
  const totals = hub?.totals;
  const legacy = hub !== undefined && completion.status === "absent";
  const placesWanted =
    legacy &&
    (progress.unknown !== undefined || totals === undefined || hasFoundPlaces(progress, region));
  const questsWanted =
    legacy &&
    (totals === undefined ||
      (totals.quests !== undefined &&
        (progress.unknown !== undefined || hasFoundQuests(progress))));
  const features = useOptionalDataAtom(placesWanted, featuresAtom(region));
  const featured = useOptionalDataAtom(placesWanted, featuredContainersAtom(region));
  const quests = useOptionalDataAtom(questsWanted, questsAtom(region));
  if (hub === undefined) return undefined;
  if (completion.status === "loading")
    return { places: undefined, quests: undefined, completion: undefined };
  if (completion.status === "ready") {
    const groups = completion.tallies.get(region) ?? [];
    // An unknown found count shows the total alone, as a count with nothing found does.
    const original = completion.totals.regions.find((each) => each.region === region)?.groups;
    const row = (only: ReadonlyArray<CompletionGroup>): Row => {
      const { total, found } = sumTallies(groups, only);
      if (total === 0) {
        return original?.some((each) => only.includes(each.group) && each.total > 0)
          ? "unknown"
          : null;
      }
      return { total, found: found ?? 0 };
    };
    return {
      places: row(PIN_GROUPS),
      quests: row(QUEST_GROUPS),
      completion: sumTallies(groups),
    };
  }
  const featuresFile = successOf(features);
  const placesFile =
    featuresFile === undefined || AsyncResult.isInitial(featured)
      ? undefined
      : placesTally(featuresFile, successOf(featured), progress);
  const questsFile = successOf(quests);
  const countedQuests = questsFile === undefined ? undefined : questsTally(questsFile, progress);
  return {
    places: rowOf(
      totals?.places ?? featuresFile?.features.length,
      placesWanted,
      features,
      placesFile,
      progress.unknown !== undefined,
    ),
    quests: rowOf(
      totals?.quests ?? questsFile?.quests.length,
      questsWanted,
      quests,
      countedQuests,
      progress.unknown !== undefined,
    ),
    completion: null,
  };
}

function rowOf(
  total: number | undefined,
  wanted: boolean,
  result: AsyncResult.AsyncResult<unknown, unknown>,
  counted: Tally | undefined,
  partial: boolean,
): Row {
  if (counted !== undefined) return partial && counted.total === 0 && total ? "unknown" : counted;
  if (total !== undefined && !partial) return { total, found: 0 };
  return wanted && !AsyncResult.isFailure(result) ? undefined : null;
}

// The hook's own type runs too deep for the compiler with this many keys.
type Translate = TFunction;

const tallyText = (t: Translate, language: string, tally: Tally): string =>
  tally.found === 0
    ? formatNumber(tally.total, language)
    : t("progress.foundDescription", {
        found: formatNumber(tally.found, language),
        total: formatNumber(tally.total, language),
      });

const unknownSummary = (summary: Summary) =>
  (summary.places === "unknown" || summary.quests === "unknown") &&
  [summary.places, summary.quests].every((row) => row === null || row === "unknown") &&
  !summary.completion?.total;

const rowText = (t: Translate, language: string, row: Row): string => {
  if (row === "unknown") return t("save.unknownProgress");
  if (row === null) return "";
  return row === undefined ? t("loading") : tallyText(t, language, row);
};

function announcement(t: Translate, language: string, name: string, summary: Summary): string {
  if (unknownSummary(summary)) return t("save.unknownMark", { label: name });
  const counts = {
    name,
    places: rowText(t, language, summary.places),
    quests: rowText(t, language, summary.quests),
  };
  const share = summary.completion;
  if (share === null || share?.total === 0) return t("home.card.announcement", counts);
  return t("home.card.announcementCompletion", {
    ...counts,
    completion:
      share === undefined
        ? t("loading")
        : share.found === undefined
          ? t("completion.totalOnly", {
              count: share.total,
              total: formatNumber(share.total, language),
            })
          : formatPercent(completionShare(share.found, share.total), language),
  });
}

// The game's map tooltip (docs/ui.md section 6.8): the title, then the region's counts.
function RegionCard(props: {
  readonly region: Region["id"];
  readonly name: string;
  readonly sharing: ReadonlyArray<string>;
  readonly summary: Summary | undefined;
}): ReactNode {
  const { t, i18n } = useTranslation();
  const unknown = props.summary && unknownSummary(props.summary);
  const rows = [
    { key: "places", label: t("home.card.places"), row: props.summary?.places },
    { key: "quests", label: t("home.card.quests"), row: props.summary?.quests },
  ].filter(({ row }) => !unknown && row !== null);
  return (
    <div className={`${PANEL_GLASS} w-72 max-w-[calc(100vw-2*--spacing(2.5))] pb-3`}>
      <p className="px-3.5 pt-2.25 text-center leading-w3-card! text-w3-title w3-type-title">
        {props.name}
      </p>
      {props.sharing.length === 0 ? null : (
        <p className="mt-4 px-3.5 text-center text-balance text-w3-sub w3-type-counter">
          {t("home.card.shared", {
            names: formatList(props.sharing, i18n.language),
          })}
        </p>
      )}
      {unknown ? (
        <p className="mt-2 text-center text-w3-title w3-type-counter">
          {t("save.unknownProgress")}
        </p>
      ) : null}
      <dl className="mt-4 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 px-3.5 [p+&]:mt-2">
        {rows.map(({ key, label, row }) => (
          <div key={key} className="contents">
            <dt className="text-w3-body w3-type-body">{label}</dt>
            <dd className="text-right text-w3-title tabular-nums w3-type-body">
              {rowText(t, i18n.language, row)}
            </dd>
          </div>
        ))}
      </dl>
      {props.summary?.completion === undefined ||
      props.summary.completion === null ||
      props.summary.completion.total === 0 ? null : (
        <CompletionMeter
          label={t("completion.regionMeter", { name: props.name })}
          caption={t("home.card.completion")}
          found={props.summary.completion.found}
          total={props.summary.completion.total}
          className="mt-2 px-3.5"
        />
      )}
    </div>
  );
}

function RegionList(props: {
  readonly heading: string;
  // Why the list sits apart from the map, as "Not on the world map".
  readonly note?: string;
  readonly className: string;
  readonly items: ReadonlyArray<WorldPlace>;
  readonly completion: WorldCompletion;
  readonly ref?: Ref<HTMLDivElement>;
}): ReactNode {
  const intent = useRegionIntent();
  const heading = useId();
  const tallies = props.completion.status === "ready" ? props.completion.tallies : undefined;
  return (
    <div ref={props.ref} className={props.className}>
      <h2 id={heading} className={`${HINT_LABEL} ${props.note === undefined ? "mb-2.5" : ""}`}>
        {props.heading}
      </h2>
      {props.note === undefined ? null : (
        <p className="mb-2.5 max-w-46 text-w3-sub w3-type-counter">{props.note}</p>
      )}
      {/* One width for the list's buttons: the widest name's. */}
      <ul aria-labelledby={heading} className="inline-grid max-w-full gap-2.5">
        {props.items.map((item) => (
          <li key={item.key}>
            <Button
              render={
                <Link
                  to="/$region"
                  {...intent(item.region)}
                  params={{ region: item.region }}
                  search={item.hub?.camera ?? {}}
                />
              }
              // Region names, upper case as the hub labels beside them (docs/ui.md §3.3).
              className="flex w-full uppercase"
            >
              {item.name}
            </Button>
            {props.completion.status === "loading" ? (
              <MeterSpace />
            ) : (
              <ListCompletion name={item.name} groups={tallies?.get(item.region)} />
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

// Reserve the counter line, gap and track while the completion file loads.
function MeterSpace(): ReactNode {
  return (
    <div aria-hidden="true" className="mt-1 grid gap-1 w3-type-counter">
      <div className="h-lh" />
      <div className="h-1.5" />
    </div>
  );
}

// Under its button, outside the link, so the region's name stays the link's name for the bridge.
function ListCompletion(props: {
  readonly name: string;
  readonly groups: ReadonlyArray<GroupTally> | undefined;
}): ReactNode {
  const { t } = useTranslation();
  if (props.groups === undefined) return null;
  const { found, total } = sumTallies(props.groups);
  return total === 0 ? null : (
    <CompletionMeter
      label={t("completion.regionMeter", { name: props.name })}
      found={found}
      total={total}
      className="mt-1 px-1"
    />
  );
}

// The game brightens a hub's icon under the pointer (updateAreaSelection); the atlas does it with
// CSS on the resting icon (world-view.css). On a phone the list under the map names the hubs, so
// the map's links are for the pointer only. The link is the hub's hit box; its icon overflows it.
function HubLink(props: {
  readonly shown: Shown;
  readonly hit: Box;
  readonly origin: readonly [number, number];
  readonly src: (art: WorldArt) => string;
  readonly decorative: boolean;
  readonly open: boolean;
  readonly side: Side;
  readonly card: ReactNode;
  // The label's measured width per px of type, once it is drawn.
  readonly labelEms: number | undefined;
  readonly onOpenChange: (open: boolean) => void;
}): ReactNode {
  const { t } = useTranslation();
  const intent = useRegionIntent();
  const { shown, hit, origin, src } = props;
  const { hub } = shown;
  const [hitX, hitY, hitWidth] = hit;
  const [labelX, labelY, labelWidth] = hub.label.box;
  const font = `max(${stagePx(hub.label.size)}, ${LABEL_MIN}rem)`;
  const labelSpan = `calc(${props.labelEms ?? 0} * ${font})`;
  const labelRight = stagePx(hitX + hitWidth - (labelX + labelWidth));
  const content = (
    <>
      <img
        ref={revealImage}
        decoding="async"
        alt=""
        aria-hidden="true"
        src={src(hub.rest)}
        className="w3-world-icon pointer-events-none absolute block max-w-none"
        style={placed(hub.rest.box, [hitX, hitY])}
      />
      {props.decorative ? null : (
        <span
          data-label={hub.hub}
          className="w3-world-label absolute"
          style={{
            top: stagePx(labelY - hitY),
            fontSize: font,
            ...(hub.label.align === "left"
              ? { left: stagePx(labelX - hitX) }
              : { right: labelRight }),
          }}
        >
          {/* The label's box takes its taps; its glyphs reach above it, over a neighbour's link. */}
          <span className="pointer-events-none">{shown.name}</span>
        </span>
      )}
    </>
  );
  const link = {
    to: "/$region" as const,
    ...intent(hub.region),
    params: { region: hub.region },
    search: hub.camera ?? {},
  };
  const className = "w3-world-hub group absolute block";
  // The focus ring goes round the icon and its label together (world-view.css).
  const style = {
    ...placed(hit, origin),
    "--label-left":
      hub.label.align === "left"
        ? stagePx(labelX - hitX)
        : `calc(100% - ${labelRight} - ${labelSpan})`,
    "--label-top": stagePx(labelY - hitY),
    "--label-width": labelSpan,
    "--label-height": font,
  };
  if (props.decorative) {
    return (
      <Link
        {...link}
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
      open={props.open}
      delay={CARD_DELAY}
      closeDelay={CARD_CLOSE_DELAY}
      onOpenChange={(open) => props.onOpenChange(open)}
    >
      <HoverCardTrigger
        render={<Link {...link} />}
        data-hub={hub.hub}
        className={className}
        style={style}
      >
        {content}
      </HoverCardTrigger>
      {/* The card holds no control, so the pointer passes through it to the hubs beneath. */}
      <HoverCardContent
        role="group"
        aria-label={t("home.card.label", { name: shown.name })}
        side={props.side}
        sideOffset={CARD_OFFSET}
        collisionPadding={CARD_PADDING}
        anchor={{ getBoundingClientRect: () => hubRect(hub.hub) }}
        className="pointer-events-none z-30"
      >
        {props.card}
      </HoverCardContent>
    </HoverCard>
  );
}
