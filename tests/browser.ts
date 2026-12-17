// Shared pieces of the browser tests. Runs in the browser: no `node:` imports.
// App-free: the app's own helpers are in `open-app.ts`.
import { Schema } from "effect";
import type { EventsKey } from "ol/events";
import OlMap from "ol/Map";
import { unByKey } from "ol/Observable";
import { expect, onTestFinished, vi } from "vitest";
import { userEvent, type Locator } from "vitest/browser";
import { PinArt, PinPicture, UiSymbolArt } from "../src/data/schema.ts";
import type { PinArtSet } from "../src/map/pin-art.ts";
import { LEGEND_SCALE, MAP_SCALE, TWIPS_PER_PIXEL } from "../src/map/pin-symbols.ts";
import { parse, transitionsDone, type Colour } from "./contrast/paint.ts";

export {
  DERIVED_SEARCH,
  layerOf,
  LEVELS,
  manifestOf,
  NO_ARTWORK,
  POINT_BOUNDS,
  requestedUrls,
  serve,
  urlOf,
} from "./serve.ts";

/** A 1 x 1 transparent PNG. */
export const PIXEL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

/**
 * The interface symbols `GameSymbol` reads, each at its size in CSS px, at pixel ratio 1; the files
 * are not served, so the images stay empty and only their boxes are laid out.
 */
export const gameSymbols = (
  sizes: Readonly<Record<string, readonly [number, number]>>,
): { readonly symbols: ReadonlyMap<string, UiSymbolArt>; readonly pixelRatio: number } => ({
  pixelRatio: 1,
  symbols: new Map(
    Object.entries(sizes).map(([name, [width, height]]) => {
      const file = `data/ui/${name}.0000000000000000.svg`;
      return [
        name,
        Schema.decodeSync(UiSymbolArt)({ name, files: [file, file, file], width, height }),
      ];
    }),
  ),
});

/** A picture's size and anchor at `scale` in JPEXS's pin box, as the extractor's `pinView` makes it. */
const pinBox = (scale: number) => {
  const perTwip = scale / TWIPS_PER_PIXEL;
  return {
    width: Math.ceil(791 * perTwip + 4),
    height: Math.ceil(878 * perTwip + 4),
    anchor: [381 * perTwip + 2, 401 * perTwip + 2] as const,
  };
};

/** An SVG of `d` (twips, even-odd, filled with `colour`) in the pin box at the map's scale, decoded. */
const pinImage = async (d: string, colour: string): Promise<HTMLImageElement> => {
  const { width, height, anchor } = pinBox(MAP_SCALE);
  const perTwip = MAP_SCALE / TWIPS_PER_PIXEL;
  const viewBox = [-anchor[0] / perTwip, -anchor[1] / perTwip, width / perTwip, height / perTwip];
  const image = new Image();
  image.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox.join(" ")}"><path fill-rule="evenodd" fill="${colour}" d="${d}"/></svg>`,
  )}`;
  await image.decode();
  return image;
};

/** A square of `half` × `halfHeight` twips round the origin, as path data. */
const square = (half: number, halfHeight = half): string =>
  `M${-half} ${-halfHeight}L${half} ${-halfHeight}L${half} ${halfHeight}L${-half} ${halfHeight}Z`;

/**
 * Pin art for the map tests: each of `ids` an orange ring from 40 to 100 twips round its anchor,
 * and, with `glow`, an opaque selection glow `glow` twips across each way from the anchor.
 */
export const pinArtSet = async (
  ids: ReadonlyArray<string>,
  glow?: readonly [number, number],
): Promise<PinArtSet> => {
  const picture = (id: string, scale: number) => {
    const file = `data/pins/${id}.0000000000000000.svg`;
    return Schema.decodeSync(PinPicture)({ files: [file, file, file], ...pinBox(scale) });
  };
  const ring = await pinImage(`${square(100)}${square(40)}`, "#ff9900");
  return {
    symbols: new Map(
      ids.map((id) => [
        id,
        Schema.decodeSync(PinArt)({
          id,
          viewBox: [-100, -100, 200, 200],
          map: picture(id, MAP_SCALE),
          legend: picture(id, LEGEND_SCALE),
        }),
      ]),
    ),
    images: new Map(ids.map((id) => [id, ring])),
    glow:
      glow === undefined
        ? undefined
        : {
            picture: picture("pinGlow", MAP_SCALE),
            image: await pinImage(square(glow[0], glow[1]), "#123456"),
          },
  };
};

const TEST_SOURCE = { bundle: "test", depotPath: "test", recordIndex: 0, contentHash: "test" };

// For `serve`: the two art indexes as the extractor writes them, naming files that `recordImages`
// answers, and the entry fields that point at them.
export const artIndexFiles = (
  pinIds: ReadonlyArray<string>,
  symbolNames: ReadonlyArray<string>,
  viewBox: readonly [number, number, number, number] = [-100, -100, 200, 200],
): Readonly<Record<string, unknown>> & {
  readonly entry: { readonly pinSymbols: string; readonly uiElements: string };
} => {
  const picture = (id: string, scale: number) => {
    const file = `data/pins/${id}.0000000000000000.svg`;
    return { files: [file, file, file], ...pinBox(scale) };
  };
  const entry = {
    pinSymbols: "data/pin-symbols.1111111111111111.json",
    uiElements: "data/ui-elements.2222222222222222.json",
  };
  return {
    entry,
    [`/${entry.pinSymbols}`]: {
      source: TEST_SOURCE,
      spriteClass: "test",
      symbols: pinIds.map((id) => ({
        id,
        viewBox,
        map: picture(id, MAP_SCALE),
        legend: picture(id, LEGEND_SCALE),
      })),
    },
    [`/${entry.uiElements}`]: {
      sources: [TEST_SOURCE],
      frames: [],
      symbols: symbolNames.map((name) => {
        const file = `data/ui/${name}.0000000000000000.svg`;
        return { name, files: [file, file, file], width: 20, height: 20 };
      }),
      bitmaps: [],
      glow: picture("pinGlow", MAP_SCALE),
    },
  };
};

const ART_FILE = /\/data\/(?:pins|ui)\//;

// An art file an image names loads fixture art instead and keeps its own name in `data-art-file`.
// React's last write of an image's src goes through the property, so the setter is the one spied.
const IMAGE_SRC = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
export const answerArtImages = (fixture = PIXEL): void => {
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    value: string,
  ) {
    if (ART_FILE.test(value)) this.setAttribute("data-art-file", value);
    IMAGE_SRC.set!.call(this, value.startsWith("data:") ? value : fixture);
  });
};

export const artImages = (): ReadonlyArray<HTMLImageElement> => [
  ...document.querySelectorAll<HTMLImageElement>("img[data-art-file]"),
];
export const allLoaded = (images: ReadonlyArray<HTMLImageElement>): boolean =>
  images.every((image) => image.complete && image.naturalWidth > 0);

/** Records every image the page asks for and answers each with `answer`, a transparent pixel by default. */
export const recordImages = (answer = PIXEL): Array<string> => {
  const requested: Array<string> = [];
  vi.spyOn(HTMLImageElement.prototype, "src", "set").mockImplementation(function (
    this: HTMLImageElement,
    value: string,
  ) {
    if (!value.startsWith("data:")) requested.push(value);
    IMAGE_SRC.set!.call(this, answer);
  });
  return requested;
};

/** A catalog text with its `{{name}}` placeholders filled in, as i18next fills them. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]));

// Every map the page has drawn, for `settled`. OpenLayers adds this method as the map's target
// listener in its constructor, so a map made after this module loads is always watched.
interface Drawn {
  keys: Array<EventsKey>;
  frame: number | undefined;
  complete: number | undefined;
}
const drawn = new Map<OlMap, Drawn>();
const mapMethods = OlMap.prototype as unknown as { handleTargetChanged_: (this: OlMap) => void };
const targetChanged = mapMethods.handleTargetChanged_;
mapMethods.handleTargetChanged_ = function (this: OlMap) {
  targetChanged.call(this);
  if (!this.getTargetElement()) {
    const state = drawn.get(this);
    if (state) unByKey(state.keys);
    drawn.delete(this);
  } else if (!drawn.has(this)) {
    const state: Drawn = { frame: undefined, complete: undefined, keys: [] };
    drawn.set(this, state);
    state.keys.push(
      this.on("postrender", ({ frameState }) => {
        state.frame = frameState?.index;
      }),
    );
    // A listener also makes OpenLayers work out whether each frame showed everything it wanted.
    state.keys.push(
      this.on("rendercomplete", ({ frameState }) => {
        state.complete = frameState?.index;
      }),
    );
  }
};
const atRestMaps = (): boolean =>
  [...drawn].every(([olMap, { frame, complete }]) => {
    if (olMap.getTargetElement()?.isConnected !== true) return true;
    const view = olMap.getView();
    // A map with no size draws no frame.
    if (frame === undefined) return !olMap.getSize()?.every((length) => length > 0);
    return !view.getAnimating() && !view.getInteracting() && frame === complete;
  });
const drawnFrames = (): string => [...drawn.values()].map(({ frame }) => frame).join();

// Taken at load: a test may stub them to hold the app's own frames or timers.
const nextFrame = window.requestAnimationFrame.bind(window);
const native = { set: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window) };
// A task after those already queued. Not an idle callback: a busy machine can hold those back for
// seconds while the page has nothing left to do.
const nextTask = (): Promise<void> =>
  new Promise((resolve) => {
    const channel = new MessageChannel();
    channel.port1.onmessage = () => {
      channel.port1.close();
      resolve();
    };
    channel.port2.postMessage(undefined);
  });

// A CSS transition can move a panel without changing the DOM. Ignore perpetual animations.
const animating = () =>
  document
    .getAnimations()
    .some(
      (animation) =>
        animation.playState === "running" &&
        Number.isFinite(animation.effect?.getComputedTiming().endTime),
    );

// Wait for a stable layout and complete map frames. Callers first wait for the event, data or
// lazy content they need, since pending work can leave the page unchanged.
export const settled = async (): Promise<void> => {
  let changed = false;
  const observer = new MutationObserver(() => {
    changed = true;
  });
  observer.observe(document, {
    subtree: true,
    childList: true,
    attributes: true,
    characterData: true,
  });
  try {
    await expect
      .poll(
        async () => {
          changed = false;
          const [frames, url] = [drawnFrames(), location.href];
          await new Promise((resolve) => nextFrame(resolve));
          await new Promise((resolve) => nextFrame(resolve));
          await nextTask();
          return (
            !changed &&
            drawnFrames() === frames &&
            location.href === url &&
            atRestMaps() &&
            !animating()
          );
        },
        { interval: 0, message: "the page kept changing" },
      )
      .toBe(true);
  } finally {
    observer.disconnect();
  }
};

// A sheet can report its snap point while it is still settling.
export const atRest = async (element: Element): Promise<void> => {
  let last = Number.NaN;
  await expect
    .poll(
      async () => {
        // A starved renderer can draw no frame in 50 ms, and a slide it has not drawn reads still.
        await new Promise(requestAnimationFrame);
        if (!element.isConnected) return false;
        const top = element.getBoundingClientRect().top;
        const still = top === last;
        last = top;
        return still;
      },
      { interval: 50 },
    )
    .toBe(true);
};

// Two layout lengths in px agree to half a pixel.
export const near = (actual: number, expected: number, label?: string): void =>
  expect(
    Math.abs(actual - expected),
    label === undefined ? undefined : `${label}: ${actual} px, not ${expected} px`,
  ).toBeLessThanOrEqual(0.5);

/** Waits `ms` milliseconds: for a reaction that comes after a known delay. */
export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

const colourDelta = (rest: Colour, over: Colour): number =>
  Math.max(
    ...(["r", "g", "b"] as const).map((channel) =>
      Math.abs(rest[channel] * rest.a - over[channel] * over.a),
    ),
  );

export const expectHover = async (
  control: Locator,
  options: { readonly cursor?: "text"; readonly paint?: "background" } = {},
): Promise<void> => {
  await expect.element(control).toBeVisible();
  const element = control.element();
  const { top, bottom } = element.getBoundingClientRect();
  const root = document.documentElement;
  const neutralY = top + bottom < innerHeight ? innerHeight - 2 : 2;
  await userEvent.hover(root, {
    position: { x: 2, y: neutralY - root.getBoundingClientRect().top },
  });
  expect(element.matches(":hover")).toBe(false);
  await transitionsDone(element);
  const paint = () => {
    const { color, backgroundColor, filter } = getComputedStyle(element);
    return {
      text: parse(color),
      fill: parse(backgroundColor),
      brightness: Number(/brightness\(([^)]+)\)/.exec(filter)?.[1] ?? 1),
    };
  };
  const rest = paint();
  await control.hover();
  expect(element.matches(":hover")).toBe(true);
  expect(getComputedStyle(element).cursor).toBe(options.cursor ?? "pointer");
  await expect
    .poll(
      () => {
        const over = paint();
        const fillChanged = colourDelta(rest.fill, over.fill) >= 16 / 255;
        if (options.paint === "background") return fillChanged;
        return (
          fillChanged ||
          colourDelta(rest.text, over.text) >= 16 / 255 ||
          Math.abs(rest.brightness - over.brightness) >= 0.15
        );
      },
      {
        message: element.getAttribute("aria-label") ?? element.textContent ?? undefined,
      },
    )
    .toBe(true);
};

// Subscribe before the action, since some map events arrive synchronously.
export const mapEvent = (
  olMap: OlMap,
  type: "singleclick" | "dblclick" | "moveend" | "rendercomplete" | "postrender",
): Promise<void> =>
  new Promise((resolve) => {
    olMap.once([type], () => resolve());
  });

// OpenLayers delays singleclick to distinguish it from dblclick. Remove both listeners together.
export const clickTold = (olMap: OlMap): Promise<void> =>
  new Promise((resolve) => {
    const done = () => {
      unByKey(keys);
      resolve();
    };
    const keys = olMap.on(["singleclick", "dblclick"], done);
  });

// A click intercepted by an overlay never reaches the map and has no singleclick to wait for.
export const afterClicks = async (step: () => unknown): Promise<void> => {
  const told: Array<Promise<void>> = [];
  const keys = [...drawn.keys()]
    .filter((olMap) => olMap.getTargetElement()?.isConnected === true)
    .map((olMap) =>
      olMap.on("click", () => {
        told.push(clickTold(olMap));
      }),
    );
  try {
    await step();
  } finally {
    unByKey(keys);
  }
  await Promise.all(told);
  await settled();
};

// OpenLayers reads Date.now for animation progress. Give each step two frames to draw.
export const holdClock = () => {
  let now = Date.now();
  const clock = vi.spyOn(Date, "now").mockImplementation(() => now);
  onTestFinished(() => clock.mockRestore());
  return async (ms: number): Promise<void> => {
    now += ms;
    await new Promise((resolve) => nextFrame(resolve));
    await new Promise((resolve) => nextFrame(resolve));
  };
};

// The map's next frame that shows everything it wants to.
export const renderComplete = (olMap: OlMap): Promise<void> => mapEvent(olMap, "rendercomplete");

// Hold one delay for one action. Other delays still use the browser clock.
export const holdTimers = (ms: number) => {
  const held = new Map<number, () => void>();
  // Below zero, so a held timer's id is never one the browser gave out.
  let scheduled = 0;
  const set = vi.spyOn(window, "setTimeout").mockImplementation(((
    handler: TimerHandler,
    delay?: number,
    ...args: Array<unknown>
  ) => {
    if (delay !== ms || typeof handler !== "function") return native.set(handler, delay, ...args);
    scheduled += 1;
    const id = -scheduled;
    held.set(id, () => {
      handler(...args);
    });
    return id;
  }) as typeof setTimeout);
  const clear = vi.spyOn(window, "clearTimeout").mockImplementation((id) => {
    if (typeof id === "number" && held.delete(id)) return;
    native.clear(id);
  });
  const restore = () => {
    set.mockRestore();
    clear.mockRestore();
  };
  onTestFinished(restore);
  return {
    scheduled: (): number => scheduled,
    pending: (): number => held.size,
    run: (): void => {
      restore();
      expect(held.size, "ambiguous held timers").toBeLessThanOrEqual(1);
      const [run] = held.values();
      held.clear();
      run?.();
    },
  };
};
