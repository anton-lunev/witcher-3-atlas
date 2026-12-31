import { useAtom, useAtomValue } from "@effect/atom-react";
import { Button } from "@ui-sdk/react/button";
import { Toggle } from "@ui-sdk/react/toggle";
import { LinkIcon, LocateFixedIcon, LocateIcon, MapIcon, MinusIcon, PlusIcon } from "lucide-react";
import type { Coordinate } from "ol/coordinate";
import { containsCoordinate, getCenter, getHeight, getWidth } from "ol/extent";
import OlMap from "ol/Map";
import View from "ol/View";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import type { LoadedRegion } from "../data/atlas-data.ts";
import { followPlayerAtom, shownSaveAtom } from "../saves/save-view.ts";
import { SceneControls, SceneToggle } from "../scene/SceneControls.tsx";
import { useShortcutTooltip } from "../shortcuts/useShortcutAria.ts";
import { overviewAtom } from "../state/preferences.ts";
import { Button as IconButton, buttonVariants } from "../components/ui/button.tsx";
import { PANEL_GLASS } from "../ui/classes.ts";
import { createOverviewLayer, disposeMap } from "./layers.ts";
import { MapSettings } from "./MapSettings.tsx";
import type { PinArtSet } from "./pin-art.ts";
import { MapKey } from "../ui/MapKey.tsx";
import { useMap } from "./MapContext.ts";
import { zoomBy } from "./motion.ts";
import { layerExtent } from "./region.ts";

const WIDE = "(min-width: 64rem)";
// docs/ui.md §6.19: too short for the whole column, so Map key leaves it for the foot.
const SHORT =
  "(orientation: portrait) and (height < 44.75rem), (orientation: landscape) and (height < 23rem)";
const matches = (query: string) => () => matchMedia(query).matches;
const watch = (query: string) => (change: () => void) => {
  const media = matchMedia(query);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
};
const wide = matches(WIDE);
const subscribe = watch(WIDE);
const short = matches(SHORT);
const subscribeShort = watch(SHORT);

const overlaps = (one: DOMRect, other: DOMRect): boolean =>
  one.left < other.right &&
  other.left < one.right &&
  one.top < other.bottom &&
  other.top < one.bottom;

const CORNER_GROUP = "w3-frame pointer-events-auto flex flex-col [&>:not(:first-child)]:border-t-0";

export function RegionOverview(props: {
  readonly region: LoadedRegion;
  readonly card: HTMLElement | null;
  readonly zoomKeys?: { readonly in: string | undefined; readonly out: string | undefined };
  readonly onCopyView?: ((opener: HTMLElement) => void) | undefined;
  readonly sheetFull?: boolean;
  readonly art: PinArtSet | undefined;
  readonly shortcuts: ReactNode;
  readonly hasScene?: boolean;
}): ReactNode {
  const { t } = useTranslation();
  const [choice, setChoice] = useAtom(overviewAtom);
  const wideScreen = useSyncExternalStore(subscribe, wide);
  const spill = useSyncExternalStore(subscribeShort, short);
  const requested = choice ?? wideScreen;
  const frame = useRef<HTMLDivElement>(null);
  const [overlapsCard, setOverlapsCard] = useState(false);
  const card = props.card;
  useLayoutEffect(() => {
    const element = frame.current;
    if (card === null || element === null) {
      setOverlapsCard(false);
      return;
    }
    const measure = () => {
      setOverlapsCard(overlaps(element.getBoundingClientRect(), card.getBoundingClientRect()));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    observer.observe(card);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, { passive: true });
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure);
    };
  }, [card, requested]);
  const extent = layerExtent(props.region.manifest);
  const aspect = getWidth(extent) / getHeight(extent);
  return (
    <div
      data-map-cover="right"
      // A full sheet leaves no map, and its column would sit above the viewport, still in the tab order.
      inert={props.sheetFull}
      className={`${props.sheetFull === true ? "invisible " : ""}pointer-events-none absolute right-2.5 bottom-2.5 z-12 flex items-end gap-2 transition-[bottom] duration-250 ease-out sheet:bottom-[calc(var(--sheet-top,var(--spacing-w3-sheet-peek))+var(--spacing-w3-edge-gutter))] lg:right-4 lg:bottom-4`}
    >
      {requested ? (
        <div
          ref={frame}
          className={`${PANEL_GLASS} pointer-events-auto p-1 ${overlapsCard ? "invisible" : ""}`}
        >
          <div
            style={{ "--w3-overview-aspect": aspect } as CSSProperties}
            className="relative aspect-(--w3-overview-aspect) w-[min(--spacing(42),calc(--spacing(24)*var(--w3-overview-aspect)))] overflow-hidden bg-w3-screen md:w-[min(--spacing(50),calc(--spacing(32)*var(--w3-overview-aspect)))]"
          >
            {overlapsCard ? null : <Overview region={props.region} />}
          </div>
        </div>
      ) : null}
      {props.hasScene ? <SceneControls /> : null}
      <div className="flex flex-col items-center gap-2">
        <FollowButton />
        {spill ? <MapKey art={props.art} spill /> : null}
        <div className={CORNER_GROUP}>
          <MapSettings />
          {spill ? null : <MapKey art={props.art} overview={requested && !overlapsCard} />}
          {props.shortcuts}
        </div>
        <ZoomButtons keys={props.zoomKeys} />
        <div className={CORNER_GROUP}>
          {props.onCopyView === undefined ? null : (
            <IconButton
              aria-label={t("share.view")}
              title={t("share.view")}
              variant="corner"
              onClick={(event) => props.onCopyView?.(event.currentTarget)}
            >
              <LinkIcon aria-hidden="true" className="size-4" />
            </IconButton>
          )}
          {props.hasScene ? <SceneToggle /> : null}
          <Toggle
            pressed={requested && !overlapsCard}
            disabled={overlapsCard}
            onPressedChange={setChoice}
            aria-label={t("overview.show")}
            title={t("overview.show")}
            className={buttonVariants({ variant: "corner" })}
          >
            <MapIcon aria-hidden="true" className="size-4" />
          </Toggle>
        </div>
      </div>
    </div>
  );
}

function FollowButton(): ReactNode {
  const { t } = useTranslation();
  const placed = useAtomValue(shownSaveAtom, (source) => source?.player?.region !== undefined);
  const [follow, setFollow] = useAtom(followPlayerAtom);
  if (!placed) return null;
  return (
    <Toggle
      data-corner-follow=""
      pressed={follow}
      onPressedChange={setFollow}
      aria-label={t("save.followPlayer")}
      title={t("save.followPlayer")}
      className={buttonVariants({ variant: "corner", iconStyle: "framed" })}
    >
      {follow ? (
        <LocateFixedIcon aria-hidden="true" className="size-4" />
      ) : (
        <LocateIcon aria-hidden="true" className="size-4" />
      )}
    </Toggle>
  );
}

function ZoomButtons(props: {
  readonly keys: { readonly in: string | undefined; readonly out: string | undefined } | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const tooltip = useShortcutTooltip();
  const map = useMap();
  const view = map.getView();
  const zoom = useSyncExternalStore(
    (changed) => {
      map.on("moveend", changed);
      return () => map.un("moveend", changed);
    },
    () => view.getZoom(),
  );
  return (
    <div className={CORNER_GROUP}>
      <IconButton
        aria-label={t("overview.zoomIn")}
        title={tooltip(t("overview.zoomIn"), "+")}
        aria-keyshortcuts={props.keys?.in}
        disabled={zoom !== undefined && zoom >= view.getMaxZoom()}
        variant="corner"
        onClick={() => zoomBy(view, 1)}
      >
        <PlusIcon aria-hidden="true" className="size-4" />
      </IconButton>
      <IconButton
        aria-label={t("overview.zoomOut")}
        title={tooltip(t("overview.zoomOut"), "-")}
        aria-keyshortcuts={props.keys?.out}
        disabled={zoom !== undefined && zoom <= view.getMinZoom()}
        variant="corner"
        onClick={() => zoomBy(view, -1)}
      >
        <MinusIcon aria-hidden="true" className="size-4" />
      </IconButton>
    </div>
  );
}

interface Drag {
  readonly pointer: number;
  readonly startX: number;
  readonly startY: number;
  readonly offset: Coordinate;
  moved: boolean;
}

// docs/ui.md section 6.19.
const DRAG_DISTANCE = 4;

function Overview({ region }: { readonly region: LoadedRegion }): ReactNode {
  const { t } = useTranslation();
  const main = useMap();
  const target = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLSpanElement>(null);
  const inset = useRef<OlMap>(null);
  const drag = useRef<Drag>(null);

  useEffect(() => {
    const element = target.current;
    const rectangle = box.current;
    if (element === null || rectangle === null) return;
    const mainView = main.getView();
    const projection = mainView.getProjection();
    const extent = layerExtent(region.manifest);
    const view = new View({
      projection,
      enableRotation: false,
      center: getCenter(extent),
      resolution: 1,
      maxResolution: Math.max(getWidth(extent), getHeight(extent)),
    });
    const overview = new OlMap({ target: element, view, controls: [], interactions: [] });
    const layer = createOverviewLayer(region, projection);
    if (layer !== undefined) overview.addLayer(layer);
    inset.current = overview;
    const fit = () => {
      const size = overview.getSize();
      if (size === undefined) return;
      const [width = 0, height = 0] = size;
      if (width > 0 && height > 0) {
        view.setResolution(Math.max(getWidth(extent) / width, getHeight(extent) / height));
      }
    };
    let lastX = Number.NaN;
    let lastY = Number.NaN;
    let lastW = Number.NaN;
    let lastH = Number.NaN;
    const update = () => {
      const size = main.getSize();
      const [width = 0, height = 0] = overview.getSize() ?? [];
      if (size === undefined || width === 0 || height === 0) return;
      const [west = 0, south = 0, east = 0, north = 0] = mainView.calculateExtent(size);
      const [left, top] = overview.getPixelFromCoordinate([west, north]) ?? [];
      const [right, bottom] = overview.getPixelFromCoordinate([east, south]) ?? [];
      if (left === undefined || top === undefined || right === undefined || bottom === undefined)
        return;
      const x = Math.max(0, left);
      const y = Math.max(0, top);
      const w = Math.max(0, Math.min(width, right) - x);
      const h = Math.max(0, Math.min(height, bottom) - y);
      if (x !== lastX || y !== lastY) {
        lastX = x;
        lastY = y;
        rectangle.style.transform = `translate3d(${x}px, ${y}px, 0)`;
      }
      if (w !== lastW) {
        lastW = w;
        rectangle.style.width = `${w}px`;
      }
      if (h !== lastH) {
        lastH = h;
        rectangle.style.height = `${h}px`;
      }
    };
    fit();
    overview.on("change:size", fit);
    overview.on("postrender", update);
    main.on("postrender", update);
    return () => {
      if (drag.current?.moved === true) mainView.endInteraction(0);
      drag.current = null;
      main.un("postrender", update);
      inset.current = null;
      disposeMap(overview);
    };
  }, [main, region]);

  const view = main.getView();
  const extent = layerExtent(region.manifest);
  const at = (event: PointerEvent<HTMLButtonElement>): Coordinate | undefined => {
    const { left, top } = event.currentTarget.getBoundingClientRect();
    return inset.current?.getCoordinateFromPixel([event.clientX - left, event.clientY - top]);
  };
  const finish = (event: PointerEvent<HTMLButtonElement>, cancelled: boolean) => {
    const active = drag.current;
    if (active?.pointer !== event.pointerId) return;
    drag.current = null;
    if (active.moved) view.endInteraction(0);
    else if (!cancelled) {
      const point = at(event);
      if (point !== undefined) view.setCenter(point);
    }
  };
  return (
    <>
      <div ref={target} aria-hidden="true" data-overview-art="" className="absolute inset-0" />
      <span
        ref={box}
        aria-hidden="true"
        data-overview-viewport=""
        className="pointer-events-none absolute top-0 left-0 border border-w3-bright shadow-sm shadow-black will-change-transform"
      />
      <Button
        aria-label={t("overview.centre")}
        className="absolute inset-0 touch-none cursor-crosshair border border-transparent select-none transition-colors ease-out hover:border-w3-bright active:cursor-grabbing focus-visible:-outline-offset-4"
        onClick={(event) => {
          if (event.detail === 0) view.setCenter(getCenter(extent));
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || drag.current !== null) return;
          const point = at(event);
          if (point === undefined) return;
          const [x = 0, y = 0] = point;
          const [cx = x, cy = y] = view.getCenter() ?? [];
          const inside = containsCoordinate(view.calculateExtent(main.getSize()), point);
          view.cancelAnimations();
          drag.current = {
            pointer: event.pointerId,
            startX: event.clientX,
            startY: event.clientY,
            offset: inside ? [cx - x, cy - y] : [0, 0],
            moved: false,
          };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={(event) => {
          const active = drag.current;
          if (active?.pointer !== event.pointerId) return;
          const point = at(event);
          if (point === undefined) return;
          if (!active.moved) {
            if (
              Math.hypot(event.clientX - active.startX, event.clientY - active.startY) <
              DRAG_DISTANCE
            )
              return;
            active.moved = true;
            view.beginInteraction();
          }
          const [x = 0, y = 0] = point;
          const [dx = 0, dy = 0] = active.offset;
          view.setCenter([x + dx, y + dy]);
        }}
        onPointerUp={(event) => finish(event, false)}
        onPointerCancel={(event) => finish(event, true)}
        onLostPointerCapture={(event) => finish(event, true)}
      />
    </>
  );
}
