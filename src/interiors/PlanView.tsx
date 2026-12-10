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
import type { PinArt, PlanLevelImage } from "../data/schema.ts";
import type { FloorMarker } from "../quests/model.ts";
import { PANEL } from "../ui/classes.ts";
import { artFile, usePixelRatio } from "../ui/gameUi.tsx";
import { RADIANS_PER_DEGREE, worldToFloor } from "./model.ts";
import { layoutPlan, levelNumber, type PlacedPiece, type Plan, type PlanLayout } from "./plans.ts";
import type { PlanPin } from "./useIndoorFloor.ts";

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

// A small building's picture is 48 px; past three times it is only blur (docs/ui.md, 6.10).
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

// CSS matrix() takes plain numbers: a move by x, y in pixels, a clockwise turn and a scale.
function placement(x: number, y: number, degrees = 0, scale = 1): string {
  const turn = degrees * RADIANS_PER_DEGREE;
  const cos = Math.cos(turn) * scale;
  const sin = Math.sin(turn) * scale;
  return `matrix(${cos}, ${sin}, ${-sin}, ${cos}, ${x}, ${y})`;
}

const minScale = (fit: View): number => fit.scale / 2;
const maxScale = (fit: View): number => Math.max(MAX_SCALE, fit.scale);

// The view's centre stays on the plan, so a drag cannot lose it in the void.
function bounded(view: View, size: Size, layout: PlanLayout): View {
  const clamp = (value: number, centre: number, length: number) =>
    Math.min(centre, Math.max(centre - length * view.scale, value));
  return {
    scale: view.scale,
    x: clamp(view.x, size.width / 2, layout.width),
    y: clamp(view.y, size.height / 2, layout.height),
  };
}

function zoomAt(view: View, factor: number, at: Point, fit: View): View {
  const scale = Math.min(Math.max(view.scale * factor, minScale(fit)), maxScale(fit));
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

// Two pins of one name on one level get a number, so every button has its own name.
function pinLabels(
  pins: ReadonlyArray<PlanPin>,
  label: (pin: PlanPin, index: number | undefined) => string,
): ReadonlyArray<string> {
  const key = (pin: PlanPin) => `${pin.label}\n${pin.level}`;
  const total = new Map<string, number>();
  for (const pin of pins) total.set(key(pin), (total.get(key(pin)) ?? 0) + 1);
  const seen = new Map<string, number>();
  return pins.map((pin) => {
    if (total.get(key(pin)) === 1) return label(pin, undefined);
    const index = (seen.get(key(pin)) ?? 0) + 1;
    seen.set(key(pin), index);
    return label(pin, index);
  });
}

export function PlanView(props: {
  readonly plan: Plan;
  readonly level: number;
  readonly baseUrl: string;
  readonly markers?: ReadonlyArray<FloorMarker> | undefined;
  readonly entrances?: ReadonlyArray<PlanPin> | undefined;
  readonly pins?: ReadonlyArray<PlanPin> | undefined;
  readonly onPin?: ((pin: PlanPin) => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const viewport = useRef<HTMLDivElement>(null);
  const keysHint = useId();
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

  const ready =
    layout !== undefined && shown !== undefined && fit !== undefined && size !== undefined
      ? { layout, shown, fit, size }
      : undefined;
  const show = (next: View | undefined) =>
    setView(
      next === undefined || ready === undefined ? next : bounded(next, ready.size, ready.layout),
    );

  const wheel = useEffectEvent((event: WheelEvent) => {
    if (ready === undefined) return;
    event.preventDefault();
    const box = viewport.current?.getBoundingClientRect();
    if (box === undefined) return;
    const factor = event.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP;
    const at = { x: event.clientX - box.left, y: event.clientY - box.top };
    show(zoomAt(ready.shown, factor, at, ready.fit));
  });
  // React's wheel listener is passive, and the dialog behind would scroll.
  useEffect(() => {
    const element = viewport.current;
    if (element === null) return;
    element.addEventListener("wheel", wheel, { passive: false });
    return () => element.removeEventListener("wheel", wheel);
  }, []);

  const zoom = (factor: number) => {
    if (ready === undefined) return;
    const centre = { x: ready.size.width / 2, y: ready.size.height / 2 };
    show(zoomAt(ready.shown, factor, centre, ready.fit));
  };
  const pan = (dx: number, dy: number) => {
    if (ready !== undefined) show({ ...ready.shown, x: ready.shown.x + dx, y: ready.shown.y + dy });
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
      "0": () => show(undefined),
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
    const next = bounded(
      moved(start, current.pointers, ready.fit, viewport.current),
      ready.size,
      ready.layout,
    );
    current.latest = next;
    setView(next);
  };
  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const { current } = gesture;
    if (!current.pointers.delete(event.pointerId)) return;
    restart(current.latest);
    if (current.pointers.size === 0) current.latest = undefined;
  };

  const pins = props.pins ?? [];
  const pinNames = pinLabels(pins, (pin, index) =>
    index === undefined
      ? t("interior.pinOnLevel", { name: pin.label, number: levelNumber(props.plan, pin.level) })
      : t("interior.pinOnLevelNumbered", {
          name: pin.label,
          index,
          number: levelNumber(props.plan, pin.level),
        }),
  );
  const levels = props.plan.levels.map((_, level) => level);

  return (
    <div className="space-y-2.5">
      <div className="relative">
        {/* Drawn pieces and marks take no pointer events, so a drag starts on the viewport itself. */}
        <div
          ref={viewport}
          role="group"
          aria-label={t("interior.planView")}
          aria-roledescription={t("interior.planViewRole")}
          aria-describedby={keysHint}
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
            show(zoomAt(ready.shown, ZOOM_STEP, at, ready.fit));
          }}
        >
          <span id={keysHint} className="sr-only">
            {t("interior.planKeys")}
          </span>
          {ready === undefined ? null : (
            <PlanContent
              {...ready}
              plan={props.plan}
              level={props.level}
              baseUrl={props.baseUrl}
              markers={props.markers}
              entrances={props.entrances ?? []}
              onPin={props.onPin}
            />
          )}
        </div>
        <div className="absolute top-2 right-2 flex flex-col gap-1">
          <Button
            size="icon"
            className={ZOOM_BUTTON}
            aria-label={t("interior.zoomIn")}
            title={t("interior.zoomIn")}
            disabled={ready !== undefined && ready.shown.scale >= maxScale(ready.fit)}
            onClick={() => zoom(ZOOM_STEP)}
          >
            <Plus />
          </Button>
          <Button
            size="icon"
            className={ZOOM_BUTTON}
            aria-label={t("interior.zoomOut")}
            title={t("interior.zoomOut")}
            disabled={ready !== undefined && ready.shown.scale <= minScale(ready.fit)}
            onClick={() => zoom(1 / ZOOM_STEP)}
          >
            <Minus />
          </Button>
          <Button
            size="icon"
            className={ZOOM_BUTTON}
            aria-label={t("interior.zoomFit")}
            title={t("interior.zoomFit")}
            onClick={() => show(undefined)}
          >
            <Maximize />
          </Button>
        </div>
      </div>
      {pins.length === 0 ? null : (
        <section aria-label={t("interior.pinsHeading")} className="w3-frame-input-area p-2">
          {levels.map((level) => {
            const onLevel = pins.flatMap((pin, at) =>
              pin.level === level ? [{ pin, name: pinNames[at] ?? pin.label }] : [],
            );
            if (onLevel.length === 0) return null;
            return (
              <div key={level} className={cn(level !== props.level && "opacity-60")}>
                {levels.length > 1 ? (
                  <h4 className="px-2 text-w3-muted w3-type-header">
                    {t("interior.levelHeading", { number: levelNumber(props.plan, level) })}
                  </h4>
                ) : null}
                <ul className="grid gap-px sm:grid-cols-2">
                  {onLevel.map(({ pin, name }) => (
                    <li key={pin.featureId}>
                      <Button
                        className={PIN_ROW}
                        aria-label={name}
                        disabled={props.onPin === undefined}
                        onClick={() => props.onPin?.(pin)}
                      >
                        {/* The game's symbols carry a wide clear margin: shown at their own size, cropped to it. */}
                        <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden">
                          <PinPicture art={pin.art} />
                        </span>
                        <span>{pin.label}</span>
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
}

// A row as the search results draw theirs, so a long list stays compact.
const PIN_ROW =
  "w3-sel-map h-auto min-h-8.75 w-full cursor-pointer justify-start gap-2 rounded-none border-0 bg-w3-row px-2.5 py-1 text-left font-normal whitespace-normal w3-type-row text-w3-text wrap-anywhere transition-colors ease-out not-disabled:hover:bg-w3-row-hover not-disabled:hover:text-w3-bright focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-w3-accent active:not-aria-[haspopup]:translate-y-0 disabled:cursor-default disabled:opacity-100";

const ZOOM_BUTTON = `${PANEL} w3-sel-map cursor-pointer rounded-none text-w3-muted transition-colors ease-out not-disabled:hover:bg-w3-row-hover not-disabled:hover:text-w3-bright focus-visible:border-transparent active:translate-y-0 disabled:cursor-default disabled:text-w3-disabled disabled:opacity-100`;

function PinPicture(props: { readonly art: PinArt | undefined }): ReactNode {
  const ratio = usePixelRatio();
  const symbol = props.art?.map;
  return symbol === undefined ? (
    <span className="block size-2.5 rounded-full border border-w3-pin-outline bg-w3-accent" />
  ) : (
    <img
      src={`${import.meta.env.BASE_URL}${artFile(symbol.files, ratio)}`}
      alt=""
      width={symbol.width}
      height={symbol.height}
      className="block max-w-none shrink-0"
    />
  );
}

function PlanContent(props: {
  readonly layout: PlanLayout;
  readonly shown: View;
  readonly plan: Plan;
  readonly level: number;
  readonly baseUrl: string;
  readonly markers: ReadonlyArray<FloorMarker> | undefined;
  readonly entrances: ReadonlyArray<PlanPin>;
  readonly onPin: ((pin: PlanPin) => void) | undefined;
}): ReactNode {
  const { t } = useTranslation();
  const { layout, shown } = props;
  const screen = (point: Point) => {
    const { u, v } = layout.toPixel(point);
    return { x: shown.x + u * shown.scale, y: shown.y + v * shown.scale };
  };
  const onLevel = new Set(props.plan.levels[props.level]?.map(({ id }) => id));
  const current = layout.pieces.filter(({ floor }) => onLevel.has(floor.id));
  const joined = props.plan.images[props.level];
  const fillFilter = `plan-fill${useId().replaceAll(/[^\w-]/g, "")}`;
  const entranceNames = pinLabels(props.entrances, (pin, index) =>
    index === undefined
      ? t("interior.pinOnLevel", { name: pin.label, number: levelNumber(props.plan, pin.level) })
      : t("interior.pinOnLevelNumbered", {
          name: pin.label,
          index,
          number: levelNumber(props.plan, pin.level),
        }),
  );
  return (
    <>
      {/* Moved and scaled as one composited layer, so a drag repaints none of the pictures. */}
      <div
        role="img"
        aria-label={t("interior.imageAlt", { number: levelNumber(props.plan, props.level) })}
        className="pointer-events-none absolute top-0 left-0 origin-top-left will-change-transform"
        style={{
          width: layout.width,
          height: layout.height,
          transform: placement(shown.x, shown.y, 0, shown.scale),
        }}
      >
        {/* Other levels as ghosts, then this level: the extractor's seamless picture, or its pieces
            and their fills once more without their black outlines, which hides the seams. */}
        {props.plan.levels.map((_, level) =>
          level === props.level ? null : (
            <LevelPictures
              key={level}
              plan={props.plan}
              level={level}
              layout={layout}
              baseUrl={props.baseUrl}
              ghost
            />
          ),
        )}
        <LevelPictures
          plan={props.plan}
          level={props.level}
          layout={layout}
          baseUrl={props.baseUrl}
          current
        />
        {joined === undefined && current.length > 1 ? (
          <>
            {current.map((piece) => (
              <PieceImage
                key={`${piece.floor.id} fill`}
                piece={piece}
                baseUrl={props.baseUrl}
                filter={`url(#${fillFilter})`}
              />
            ))}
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
          </>
        ) : null}
      </div>
      {props.markers?.map((marker) => {
        const piece = current.find(({ floor }) => floor.id === marker.floorId);
        if (piece === undefined) return null;
        // A marker off its own floor's picture would float in the void beside the plan.
        const { u, v } = worldToFloor(piece.floor, marker.position);
        const { image } = piece.floor;
        if (u < 0 || v < 0 || u >= image.width || v >= image.height) return null;
        const { x, y } = screen(marker.position);
        return (
          <span
            key={JSON.stringify([marker.floorId, marker.position, marker.label])}
            role="img"
            aria-label={marker.label}
            className="pointer-events-none absolute top-0 left-0 size-2.5 rounded-full border border-w3-pin-outline bg-w3-quest"
            style={{ transform: `${placement(x, y)} translate(-50%, -50%)` }}
          />
        );
      })}
      {props.entrances.map((entrance, at) => {
        const { x, y } = screen(entrance.position);
        const label = entranceNames[at] ?? entrance.label;
        return (
          <Button
            key={entrance.featureId}
            variant="ghost"
            aria-label={label}
            title={label}
            disabled={props.onPin === undefined}
            className={cn(
              "absolute top-0 left-0 size-auto cursor-pointer rounded-none p-0.5 transition-[filter] ease-out hover:bg-transparent not-disabled:hover:brightness-150 focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-w3-accent disabled:cursor-default disabled:opacity-100",
              entrance.level !== props.level && "opacity-50",
            )}
            style={{ transform: `${placement(x, y)} translate(-50%, -50%)` }}
            onClick={() => props.onPin?.(entrance)}
          >
            <PinPicture art={entrance.art} />
          </Button>
        );
      })}
    </>
  );
}

function LevelPictures(props: {
  readonly plan: Plan;
  readonly level: number;
  readonly layout: PlanLayout;
  readonly baseUrl: string;
  readonly ghost?: boolean;
  readonly current?: boolean;
}): ReactNode {
  const joined = props.plan.images[props.level];
  if (joined !== undefined) {
    return (
      <JoinedImage
        image={joined}
        layout={props.layout}
        baseUrl={props.baseUrl}
        ghost={props.ghost}
        current={props.current}
      />
    );
  }
  const onLevel = new Set(props.plan.levels[props.level]?.map(({ id }) => id));
  return props.layout.pieces
    .filter(({ floor }) => onLevel.has(floor.id))
    .map((piece) => (
      <PieceImage
        key={piece.floor.id}
        piece={piece}
        baseUrl={props.baseUrl}
        ghost={props.ghost}
        current={props.current}
      />
    ));
}

const pictureClass = (ghost: boolean | undefined) =>
  cn("absolute top-0 left-0 max-w-none origin-center", ghost === true && "opacity-20 grayscale");

function JoinedImage(props: {
  readonly image: PlanLevelImage;
  readonly layout: PlanLayout;
  readonly baseUrl: string;
  readonly ghost?: boolean | undefined;
  readonly current?: boolean | undefined;
}): ReactNode {
  const { image, centre } = props.image;
  const { u, v } = props.layout.toPixel(centre);
  return (
    <img
      src={props.baseUrl + image.path}
      alt=""
      draggable={false}
      data-current={props.current === true ? "" : undefined}
      width={image.width}
      height={image.height}
      className={pictureClass(props.ghost)}
      style={{
        transform: placement(u - image.width / 2, v - image.height / 2, props.layout.yaw),
      }}
    />
  );
}

function PieceImage(props: {
  readonly piece: PlacedPiece;
  readonly baseUrl: string;
  readonly ghost?: boolean | undefined;
  readonly current?: boolean | undefined;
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
      className={pictureClass(props.ghost)}
      style={{
        transform: placement(left, top, rotate),
        filter: props.filter,
      }}
    />
  );
}
