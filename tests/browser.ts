// Shared pieces of the browser tests. Runs in the browser: no `node:` imports.
// App-free: the app's own helpers are in `open-app.ts`.
import { Predicate, Schema } from "effect";
import { expect, vi } from "vitest";
import { userEvent, type Locator } from "vitest/browser";
import {
  AtlasEntry,
  FeaturesFile,
  GwentFile,
  MerchantsFile,
  PinArt,
  PinPicture,
  QuestIndex,
  RegionManifest,
  SearchFile,
  UiSymbolArt,
} from "../src/data/schema.ts";
import type { PinArtSet } from "../src/map/pin-art.ts";
import { LEGEND_SCALE, MAP_SCALE, TWIPS_PER_PIXEL } from "../src/map/pin-symbols.ts";
import { searchIndex } from "../tools/extract/search-index.ts";
import { parse, transitionsDone, type Colour } from "./contrast/paint.ts";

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

/** The URL a `fetch` input names; the input may be a `Request`. */
export const urlOf = (input: RequestInfo | URL): string =>
  input instanceof Request ? input.url : String(input);

/** Where `serve` puts the search index it makes for an atlas.json that names none. */
export const DERIVED_SEARCH = "data/search.0000000000000000.json";

/**
 * The search index the extractor would write for the served regions' pins, quests and
 * merchants and the Gwent file. A file that is not served or does not decode is left out.
 */
const derivedSearch = (files: Readonly<Record<string, unknown>>): unknown => {
  const atlas = Schema.decodeUnknownSync(AtlasEntry)(files["/atlas.json"]);
  const read = <A>(path: string | undefined, decode: (json: unknown) => A): A | undefined => {
    if (path === undefined || !(`/${path}` in files)) return undefined;
    try {
      return decode(files[`/${path}`]);
    } catch {
      return undefined;
    }
  };
  const regions = atlas.regions.flatMap((region) => {
    const manifest = read(region.manifest, Schema.decodeUnknownSync(RegionManifest));
    if (manifest === undefined) return [];
    const dir = region.manifest.slice(0, region.manifest.lastIndexOf("/") + 1);
    const inDir = (name: string | undefined) => (name === undefined ? undefined : dir + name);
    const { features, quests, merchants } = manifest.files;
    return [
      {
        id: region.id,
        features: read(inDir(features), Schema.decodeUnknownSync(FeaturesFile))?.features ?? [],
        quests: read(inDir(quests), Schema.decodeUnknownSync(QuestIndex)),
        merchants: read(inDir(merchants), Schema.decodeUnknownSync(MerchantsFile)),
      },
    ];
  });
  const gwent = read(atlas.gwent, Schema.decodeUnknownSync(GwentFile));
  return Schema.encodeSync(SearchFile)(searchIndex({ regions, gwent }));
};

/**
 * Stubs `fetch`: a URL in `status` answers with that status, a URL in `files`
 * with the file as JSON, and any other URL with 404. An atlas.json that names no search index
 * names `DERIVED_SEARCH`, made from the served files when it is asked for.
 */
export const serve = (
  files: Readonly<Record<string, unknown>>,
  status: Readonly<Record<string, number>> = {},
) =>
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    const url = urlOf(input);
    if (url in status) return new Response("no", { status: status[url]! });
    const atlas = files["/atlas.json"];
    const derives = Predicate.isObject(atlas) && !("search" in atlas);
    if (derives && url === "/atlas.json") {
      return new Response(JSON.stringify({ ...atlas, search: DERIVED_SEARCH }));
    }
    if (derives && url === `/${DERIVED_SEARCH}`) {
      return new Response(JSON.stringify(derivedSearch(files)));
    }
    if (url in files) return new Response(JSON.stringify(files[url]));
    return new Response("no", { status: 404 });
  });

/** The URLs `fetch` was called with, in call order. */
export const requestedUrls = (spy: ReturnType<typeof serve>): Array<string> =>
  spy.mock.calls.map(([input]) => urlOf(input));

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

// The map fixture: a 512 m square region whose layers have 64 px tiles at 8
// and 4 m per pixel. Level 1 lists four cells and marks 1/0 (the north-east
// quarter) absent.
export const LEVELS = [
  { z: 0, minX: 0, maxX: 0, minY: 0, maxY: 0, absent: [] },
  { z: 1, minX: 0, maxX: 1, minY: 0, maxY: 1, absent: [{ x: 1, y: 0 }] },
];

/** An available layer of the fixture, encoded as the manifest holds it. */
export const layerOf = (kind: string) => ({
  _tag: "Available",
  kind,
  urlTemplate: `tiles/${kind}-0000000000000000/{z}/{x}/{y}.webp`,
  tileSize: 64,
  origin: { x: -256, y: 256 },
  resolutions: [8, 4],
  levels: LEVELS,
});

/** Both layers unavailable: a region without artwork. */
export const NO_ARTWORK = [
  { _tag: "Unavailable", kind: "regional", reason: "not-extracted" },
  { _tag: "Unavailable", kind: "outdoor", reason: "not-extracted" },
];

/** A settings row with an empty visible rectangle: the bounds are a point. */
export const POINT_BOUNDS = { minX: 100, minY: 50, maxX: 100, maxY: 50 };

/** A catalog text with its `{{name}}` placeholders filled in, as i18next fills them. */
export const fill = (text: string, values: Readonly<Record<string, string | number>>): string =>
  text.replace(/\{\{(\w+)\}\}/g, (_match, key: string) => String(values[key]));

/** Waits long enough for a late frame, request or navigation to show up. */
export const quiet = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 300));

/**
 * Waits until `element`'s top reads the same twice, 50 ms apart: a sheet that reports its snap point
 * while it still settles has come to rest. A loaded run takes longer than the poll's default second.
 */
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
      { interval: 50, timeout: 5000 },
    )
    .toBe(true);
};

/** Waits `ms` milliseconds: for a reaction that comes after a known delay. */
export const wait = (ms: number): Promise<void> =>
  new Promise((resolve) => setTimeout(resolve, ms));

/** A region manifest, encoded as the file holds it. */
export const manifestOf = (
  id: string,
  layers: ReadonlyArray<unknown>,
  bounds = { minX: -256, minY: -256, maxX: 256, maxY: 256 },
) => ({
  id,
  gameWorld: id.replaceAll("-", "_"),
  bounds,
  layers,
  controlPoints: [],
  files: { features: "features.0000000000000000.json" },
});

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
