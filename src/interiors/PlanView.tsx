import { Maximize, Minus, Plus } from "lucide-react";
import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { cn } from "cn";
import { Button } from "../components/ui/button.tsx";
import type { PinArt } from "../data/schema.ts";
import type { FloorMarker } from "../quests/model.ts";
import { PANEL } from "../ui/classes.ts";
import { artFile } from "../ui/gameUi.tsx";
import { usePixelRatio } from "../ui/gameUi.tsx";
import {
  layoutPlan,
  type PlacedPiece,
  type Plan,
  type PlanEntrance,
  type PlanLayout,
} from "./plans.ts";
import { worldToFloor } from "./model.ts";

interface View {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

interface Point {
  readonly x: number;
  readonly y: number;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

// A small building's picture is 48 px; past three times it is only blur.
const MAX_FIT_SCALE = 3;
const MAX_SCALE = 4;
const ZOOM_STEP = 1.5;
const WHEEL_STEP = 1.2;
const PAN_STEP = 48;
const FIT_MARGIN = 0.95;

function fitView(size: Size, layout: PlanLayout): View {
  const scale = Math.min(
    (size.width / layout.width) * FIT_MARGIN,
    (size.height / layout.height) * FIT_MARGIN,
    MAX_FIT_SCALE,
  );
  return {
    scale,
    x: (size.width - layout.width * scale) / 2,
    y: (size.height - layout.height * scale) / 2,
  };
}

function zoomAt(view: View, factor: number, at: { x: number; y: number }, fit: View): View {
  const scale = Math.min(
    Math.max(view.scale * factor, fit.scale / 2),
    Math.max(MAX_SCALE, fit.scale),
  );
  const ratio = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * ratio, y: at.y - (at.y - view.y) * ratio };
}

// One pointer pans; two pan by their midpoint and zoom by their distance.
function moved(
  start: { readonly view: View; readonly pointers: ReadonlyMap<number, Point> },
  pointers: ReadonlyMap<number, Point>,
  fit: View,
  viewport: HTMLElement | null,
): View {
  const pairs = [...start.pointers].flatMap(([id, from]) => {
    const to = pointers.get(id);
    return to === undefined ? [] : [{ from, to }];
  });
  const [a, b] = pairs;
  if (a === undefined) return start.view;
  if (b === undefined) {
    return {
      ...start.view,
      x: start.view.x + a.to.x - a.from.x,
      y: start.view.y + a.to.y - a.from.y,
    };
  }
  const box = viewport?.getBoundingClientRect();
  const mid = (p: Point, q: Point) => ({
    x: (p.x + q.x) / 2 - (box?.left ?? 0),
    y: (p.y + q.y) / 2 - (box?.top ?? 0),
  });
  const from = mid(a.from, b.from);
  const to = mid(a.to, b.to);
  const spread = Math.hypot(a.from.x - b.from.x, a.from.y - b.from.y);
  const factor = spread === 0 ? 1 : Math.hypot(a.to.x - b.to.x, a.to.y - b.to.y) / spread;
  const zoomed = zoomAt(start.view, factor, from, fit);
  return { ...zoomed, x: zoomed.x + to.x - from.x, y: zoomed.y + to.y - from.y };
}

export function PlanView(props: {
  readonly plan: Plan;
  readonly level: number;
  readonly baseUrl: string;
  readonly markers?: ReadonlyArray<FloorMarker> | undefined;
  readonly entranceSymbol?: PinArt | undefined;
  readonly onEntrance?: ((entrance: PlanEntrance) => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  // The pointers down on the viewport, and the view and pointers when the last one went down or up.
  const gesture = useRef<{
    readonly pointers: Map<number, Point>;
    start: { readonly view: View; readonly pointers: ReadonlyMap<number, Point> } | undefined;
    latest: View | undefined;
  }>({ pointers: new Map(), start: undefined, latest: undefined });
  const [size, setSize] = useState<Size>();
  const [view, setView] = useState<View>();
  const layout = layoutPlan(props.plan.levels.flat());
  const fit = size === undefined || layout === undefined ? undefined : fitView(size, layout);
  const shown = view ?? fit;

  useEffect(() => {
    const element = viewport.current;
    if (element === null) return;
    const observer = new ResizeObserver(() =>
      setSize({ width: element.clientWidth, height: element.clientHeight }),
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const wheel = useEffectEvent((event: WheelEvent) => {
    if (shown === undefined || fit === undefined) return;
    event.preventDefault();
    const box = viewport.current?.getBoundingClientRect();
    if (box === undefined) return;
    const factor = event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP;
    setView(
      zoomAt(shown, factor, { x: event.clientX - box.left, y: event.clientY - box.top }, fit),
    );
  });
  // React's wheel listener is passive, and the dialog behind would scroll.
  useEffect(() => {
    const element = viewport.current;
    if (element === null) return;
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const ready =
    layout !== undefined && shown !== undefined && fit !== undefined && size !== undefined
      ? { layout, shown, fit, size }
      : undefined;
  const zoom = (factor: number) => {
    if (ready === undefined) return;
    const centre = { x: ready.size.width / 2, y: ready.size.height / 2 };
    setView(zoomAt(ready.shown, factor, centre, ready.fit));
  };
  const pan = (dx: number, dy: number) => {
    if (ready !== undefined)
      setView({ ...ready.shown, x: ready.shown.x + dx, y: ready.shown.y + dy });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const keys: Record<string, () => void> = {
      ArrowLeft: () => pan(PAN_STEP, 0),
      ArrowRight: () => pan(-PAN_STEP, 0),
      ArrowUp: () => pan(0, PAN_STEP),
      ArrowDown: () => pan(0, -PAN_STEP),
      "+": () => zoom(ZOOM_STEP),
      "=": () => zoom(ZOOM_STEP),
      "-": () => zoom(1 / ZOOM_STEP),
      "0": () => setView(undefined),
    };
    const action = keys[event.key];
    if (action === undefined || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    action();
  };
  const restart = (view: View | undefined) => {
    const { current } = gesture;
    current.start =
      view === undefined || current.pointers.size === 0
        ? undefined
        : { view, pointers: new Map(current.pointers) };
  };
  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (ready === undefined || event.button !== 0 || event.target !== event.currentTarget) return;
    // Capture throws for a pointer the browser does not track, a synthetic one; the drag then
    // works while the pointer stays over the view.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {}
    gesture.current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    restart(gesture.current.latest ?? ready.shown);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const { current } = gesture;
    const { start } = current;
    if (ready === undefined || start === undefined || !current.pointers.has(event.pointerId))
      return;
    current.pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
    const next = moved(start, current.pointers, ready.fit, viewport.current);
    current.latest = next;
    setView(next);
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const { current } = gesture;
    if (!current.pointers.delete(event.pointerId)) return;
    restart(current.latest);
    if (current.pointers.size === 0) current.latest = undefined;
  };

  return (
    <div className="relative">
      {/* Drawn pieces and marks take no pointer events, so a drag starts on the viewport itself. */}
      <div
        ref={viewport}
        role="group"
        aria-label={t("interior.planView")}
        aria-roledescription={t("interior.planViewRole")}
        tabIndex={0}
        className="w3-frame-input-area relative h-96 cursor-grab touch-none overflow-hidden outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-w3-accent active:cursor-grabbing lg:h-140"
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onDoubleClick={(event) => {
          if (ready === undefined || event.target !== event.currentTarget) return;
          const box = event.currentTarget.getBoundingClientRect();
          const at = { x: event.clientX - box.left, y: event.clientY - box.top };
          setView(zoomAt(ready.shown, ZOOM_STEP, at, ready.fit));
        }}
      >
        {ready === undefined ? null : (
          <PlanContent
            {...ready}
            plan={props.plan}
            level={props.level}
            baseUrl={props.baseUrl}
            markers={props.markers}
            entranceSymbol={props.entranceSymbol}
            onEntrance={props.onEntrance}
          />
        )}
      </div>
      <div className="absolute top-2 right-2 flex flex-col gap-1">
        <Button
          size="icon"
          className={ZOOM_BUTTON}
          aria-label={t("interior.zoomIn")}
          title={t("interior.zoomIn")}
          onClick={() => zoom(ZOOM_STEP)}
        >
          <Plus />
        </Button>
        <Button
          size="icon"
          className={ZOOM_BUTTON}
          aria-label={t("interior.zoomOut")}
          title={t("interior.zoomOut")}
          onClick={() => zoom(1 / ZOOM_STEP)}
        >
          <Minus />
        </Button>
        <Button
          size="icon"
          className={ZOOM_BUTTON}
          aria-label={t("interior.zoomFit")}
          title={t("interior.zoomFit")}
          onClick={() => setView(undefined)}
        >
          <Maximize />
        </Button>
      </div>
    </div>
  );
}

const ZOOM_BUTTON = `${PANEL} w3-sel-map rounded-none text-w3-muted transition-none hover:bg-w3-panel hover:text-w3-bright focus-visible:border-transparent active:translate-y-0`;

function PlanContent(props: {
  readonly layout: PlanLayout;
  readonly shown: View;
  readonly plan: Plan;
  readonly level: number;
  readonly baseUrl: string;
  readonly markers: ReadonlyArray<FloorMarker> | undefined;
  readonly entranceSymbol: PinArt | undefined;
  readonly onEntrance: ((entrance: PlanEntrance) => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const ratio = usePixelRatio();
  const { layout, shown } = props;
  const screen = (point: { readonly x: number; readonly y: number }) => {
    const { u, v } = layout.toPixel(point);
    return { left: shown.x + u * shown.scale, top: shown.y + v * shown.scale };
  };
  const onLevel = new Set(props.plan.levels[props.level]?.map(({ id }) => id));
  const ghosts = layout.pieces.filter(({ floor }) => !onLevel.has(floor.id));
  const current = layout.pieces.filter(({ floor }) => onLevel.has(floor.id));
  const fillFilter = `plan-fill${useId().replaceAll(/[^\w-]/g, "")}`;
  const symbol = props.entranceSymbol?.map;
  return (
    <>
      <div
        role="img"
        aria-label={t("interior.imageAlt", { number: props.level + 1 })}
        className="pointer-events-none absolute origin-top-left"
        style={{
          left: shown.x,
          top: shown.y,
          width: layout.width,
          height: layout.height,
          scale: String(shown.scale),
        }}
      >
        {/* Other levels as ghosts, then this level, then this level's fills once more without
            their black outlines, so the seams where two pieces overlap disappear. */}
        {ghosts.map((piece) => (
          <PieceImage key={piece.floor.id} piece={piece} baseUrl={props.baseUrl} ghost />
        ))}
        {current.map((piece) => (
          <PieceImage key={piece.floor.id} piece={piece} baseUrl={props.baseUrl} current />
        ))}
        {current.length > 1
          ? current.map((piece) => (
              <PieceImage
                key={`${piece.floor.id} fill`}
                piece={piece}
                baseUrl={props.baseUrl}
                filter={`url(#${fillFilter})`}
              />
            ))
          : null}
        <svg aria-hidden="true" className="absolute size-0">
          <filter id={fillFilter} colorInterpolationFilters="sRGB">
            <feColorMatrix
              type="matrix"
              values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 5 5 5 0 -1"
              result="fill"
            />
            <feComposite in="fill" in2="SourceAlpha" operator="in" />
          </filter>
        </svg>
      </div>
      {props.markers?.map((marker) => {
        const piece = current.find(({ floor }) => floor.id === marker.floorId);
        if (piece === undefined) return null;
        // A marker off its own floor's picture would float in the void beside the plan.
        const { u, v } = worldToFloor(piece.floor, marker.position);
        const { image } = piece.floor;
        if (u < 0 || v < 0 || u >= image.width || v >= image.height) return null;
        const { left, top } = screen(marker.position);
        return (
          <span
            key={JSON.stringify([marker.floorId, marker.position, marker.label])}
            role="img"
            aria-label={marker.label}
            className="pointer-events-none absolute size-2.5 -translate-1/2 rounded-full border border-w3-pin-outline bg-w3-quest"
            style={{ left, top }}
          />
        );
      })}
      {props.plan.entrances.map((entrance, at) => {
        const { left, top } = screen(entrance.position);
        const label = t("interior.entranceAt", { number: at + 1 });
        return (
          <Button
            key={entrance.featureId}
            variant="ghost"
            aria-label={label}
            title={label}
            disabled={props.onEntrance === undefined}
            className="absolute size-auto -translate-1/2 rounded-none p-0.5 hover:bg-transparent focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-w3-accent disabled:opacity-100"
            style={{ left, top }}
            onClick={() => props.onEntrance?.(entrance)}
          >
            {symbol === undefined ? (
              <span className="block size-2.5 rounded-full border border-w3-pin-outline bg-w3-accent" />
            ) : (
              <img
                src={`${import.meta.env.BASE_URL}${artFile(symbol.files, ratio)}`}
                alt=""
                width={symbol.width}
                height={symbol.height}
                className="block max-w-none"
              />
            )}
          </Button>
        );
      })}
    </>
  );
}

function PieceImage(props: {
  readonly piece: PlacedPiece;
  readonly baseUrl: string;
  readonly ghost?: boolean;
  readonly current?: boolean;
  readonly filter?: string;
}): ReactNode {
  const { floor, left, top, rotate } = props.piece;
  return (
    <img
      src={props.baseUrl + floor.image.path}
      alt=""
      draggable={false}
      data-current={props.current === true ? "" : undefined}
      width={floor.image.width}
      height={floor.image.height}
      className={cn("absolute max-w-none", props.ghost === true && "opacity-20 grayscale")}
      style={{ left, top, rotate: `${rotate}deg`, filter: props.filter }}
    />
  );
}
