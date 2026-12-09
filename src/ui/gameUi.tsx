import { Effect } from "effect";
import { createContext, use, useEffect, useSyncExternalStore, type ReactNode } from "react";
import {
  atlasRuntime,
  entryAtom,
  successOf,
  uiElementsAtom,
  useDataAtom,
} from "../data/atlas-data.ts";
import type {
  PinFilter,
  PinLayer,
  PinPaint,
  PinSymbol,
  UiBitmap,
  UiElementsFile,
  UiFrame,
  UiSymbol,
} from "../data/schema.ts";
import { cn } from "../lib/utils.ts";
import { canvasOf, context2d, drawPinSymbol, TWIPS_PER_PIXEL } from "../map/pin-symbols.ts";
import type { UiSymbolName } from "./ui-element-names.ts";

export interface GameUi {
  readonly frames: ReadonlyArray<UiFrame>;
  readonly symbols: ReadonlyArray<UiSymbol>;
  /** Each PNG the frames name, as a data URL, so that an SVG used as an image can show it. */
  readonly images: ReadonlyMap<string, string>;
  /** Each PNG the symbols name, decoded, for the canvas that draws them. */
  readonly pictures: ReadonlyMap<string, ImageBitmap>;
  /** Drawn by the stylesheet, which loads each PNG itself. */
  readonly bitmaps: ReadonlyArray<UiBitmap>;
}

const dataUrlOf = (blob: Blob): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    // `readAsDataURL` leaves a string.
    reader.addEventListener("load", () =>
      typeof reader.result === "string" ? resolve(reader.result) : reject(reader.error),
    );
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(blob);
  });

/** Each PNG the layers name, an Image layer's own or one inside a Filter. */
export const imageHrefs = (layers: ReadonlyArray<PinLayer>): ReadonlyArray<string> =>
  layers.flatMap((layer) => {
    switch (layer._tag) {
      case "Image":
        return [layer.href];
      case "Filter":
        return layer.layers.flatMap((inner) => (inner._tag === "Image" ? [inner.href] : []));
      default:
        return [];
    }
  });

/** The elements of `file`, with each PNG of a frame or symbol fetched from `base` + its href through `fetchImage`. */
export async function loadGameUi(
  file: UiElementsFile,
  base: string,
  fetchImage: (url: string) => Promise<Blob>,
): Promise<GameUi> {
  const { frames, symbols, bitmaps } = file;
  // A frame is drawn as an SVG image, which needs a data URL; a symbol by the canvas, which needs
  // the decoded picture. Each PNG is fetched once and converted only for what names it.
  const frameHrefs = new Set(frames.flatMap((element) => imageHrefs(element.layers)));
  const symbolHrefs = new Set(symbols.flatMap((element) => imageHrefs(element.layers)));
  const images = new Map<string, string>();
  const pictures = new Map<string, ImageBitmap>();
  await Promise.all(
    [...new Set([...frameHrefs, ...symbolHrefs])].map(async (href) => {
      const blob = await fetchImage(`${base}${href}`);
      await Promise.all([
        frameHrefs.has(href) ? dataUrlOf(blob).then((url) => images.set(href, url)) : undefined,
        symbolHrefs.has(href)
          ? createImageBitmap(blob).then((picture) => pictures.set(href, picture))
          : undefined,
      ]);
    }),
  );
  return { frames, symbols, images, pictures, bitmaps };
}

const opacity = (attribute: string, paint: PinPaint): string =>
  paint.alpha === undefined ? "" : ` ${attribute}-opacity="${paint.alpha}"`;

/** The Gaussian σ of Flash's blur, in stage pixels: `passes` box blurs of width `blur` (docs/ui.md section 4.5). */
const sigma = (blur: number, passes: number): number =>
  Math.sqrt((passes * Math.max(blur * blur - 1, 0)) / 12);

/**
 * Each filter in turn: a glow, or a drop shadow moved by its distance at its angle, in its colour
 * at its alpha times its strength, under its source or, knocked out, instead of it. In twips.
 */
function filterSvg(id: string, filters: ReadonlyArray<PinFilter>): string {
  const steps = filters.map((filter, index) => {
    const source = index === 0 ? "SourceGraphic" : `f${index - 1}`;
    const deviation = [filter.blurX, filter.blurY]
      .map((blur) => sigma(blur, filter.passes) * TWIPS_PER_PIXEL)
      .join(" ");
    const distance = filter.type === "dropShadow" ? filter.distance * TWIPS_PER_PIXEL : 0;
    return [
      `<feGaussianBlur in="${source}" stdDeviation="${deviation}"/>`,
      `<feOffset dx="${distance * Math.cos(filter.angle)}" dy="${distance * Math.sin(filter.angle)}"/>`,
      `<feComponentTransfer result="b${index}"><feFuncA type="linear" slope="${filter.strength}"/></feComponentTransfer>`,
      `<feFlood flood-color="${filter.colour}" flood-opacity="${filter.alpha}"/>`,
      `<feComposite in2="b${index}" operator="in"/>`,
      filter.knockout
        ? `<feComposite in2="${source}" operator="out" result="f${index}"/>`
        : `<feMerge result="f${index}"><feMergeNode/><feMergeNode in="${source}"/></feMerge>`,
    ].join("");
  });
  return `<filter id="${id}" x="-50%" y="-50%" width="200%" height="200%" color-interpolation-filters="sRGB">${steps.join("")}</filter>`;
}

/**
 * The SVG of `layers`, their paths in twips, and the definitions it refers to. A stroke is at least
 * `hairline` stage pixels wide; no colour is changed.
 */
function svgParts(
  layers: ReadonlyArray<PinLayer>,
  images: GameUi["images"],
  hairline: number,
): { readonly defs: string; readonly body: string } {
  const defs: Array<string> = [];
  const nextId = (): string => `l${defs.length}`;
  const clipped = (clips: ReadonlyArray<string>, content: string): string =>
    clips.reduceRight((inner, d) => {
      const id = nextId();
      defs.push(`<clipPath id="${id}"><path d="${d}" clip-rule="evenodd"/></clipPath>`);
      return `<g clip-path="url(#${id})">${inner}</g>`;
    }, content);
  const draw = (layer: PinLayer): string => {
    switch (layer._tag) {
      case "Fill":
        return `<path d="${layer.d}" fill-rule="evenodd" fill="${layer.paint.colour}"${opacity("fill", layer.paint)}/>`;
      case "Stroke":
        return `<path d="${layer.d}" fill="none" stroke="${layer.paint.colour}"${opacity("stroke", layer.paint)} stroke-width="${Math.max(layer.width, hairline * TWIPS_PER_PIXEL)}" stroke-linecap="${layer.cap}" stroke-linejoin="${layer.join}"${layer.miterLimit === undefined ? "" : ` stroke-miterlimit="${layer.miterLimit}"`}/>`;
      case "Image":
        // The clip is in the shape's twips, outside the image's own matrix.
        return clipped(
          [layer.clip],
          `<image href="${images.get(layer.href) ?? ""}" width="${layer.width}" height="${layer.height}" preserveAspectRatio="none" transform="matrix(${layer.matrix.join(" ")})"${layer.smooth ? "" : ' image-rendering="pixelated"'}/>`,
        );
      case "Clip":
        return clipped(layer.clips, layer.layers.map(draw).join(""));
      case "Filter": {
        const id = nextId();
        defs.push(filterSvg(id, layer.filters));
        return `<g filter="url(#${id})">${layer.layers.map(draw).join("")}</g>`;
      }
    }
  };
  const body = layers.map(draw).join("");
  return { defs: defs.join(""), body };
}

/**
 * A frame's SVG document, nine-sliced to its size rounded to whole pixels with its own slice:
 * Chromium resamples a border image of a fractional size, which moves and thins its lines, and
 * CSS border-image's nine-slice with the same slice continues this one exactly. Each cell shows
 * the drawing through a nested `svg` that clips it on whole pixels.
 */
export function frameSvg(frame: UiFrame, images: GameUi["images"], hairline: number): string {
  const { defs, body } = svgParts(frame.layers, images, hairline);
  const [x, y, width, height] = frame.viewBox;
  const { slice } = frame;
  const cells = (start: number, size: number, whole: number) => [
    { from: start, at: 0, length: slice, scale: 1 },
    {
      from: start + slice,
      at: slice,
      length: whole - 2 * slice,
      scale: (whole - 2 * slice) / (size - 2 * slice),
    },
    { from: start + size - slice, at: whole - slice, length: slice, scale: 1 },
  ];
  const stage = (twips: number): number => twips / TWIPS_PER_PIXEL;
  const wholeWidth = Math.round(stage(width));
  const wholeHeight = Math.round(stage(height));
  const uses = cells(stage(x), stage(width), wholeWidth).flatMap((across) =>
    cells(stage(y), stage(height), wholeHeight).map(
      (down) =>
        `<svg x="${across.at}" y="${down.at}" width="${across.length}" height="${down.length}"><use href="#frame" transform="matrix(${across.scale} 0 0 ${down.scale} ${-across.from * across.scale} ${-down.from * down.scale})"/></svg>`,
    ),
  );
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wholeWidth} ${wholeHeight}" width="${wholeWidth}" height="${wholeHeight}"><defs>${defs}<g id="frame" transform="scale(${1 / TWIPS_PER_PIXEL})">${body}</g></defs>${uses.join("")}</svg>`;
}

const kebab = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** The custom property of the frame `name`: `frameSelectMap` is `--w3-frame-select-map`. */
export const frameProperty = (name: string): string =>
  `--w3-frame${kebab(name.replace(/^frame/, ""))}`;

const svgUrl = (svg: string): string => `data:image/svg+xml,${encodeURIComponent(svg)}`;

/**
 * Sets on `root.style` each frame's image and slice, and each bitmap's image as `base` + its
 * href. A line thinner than one device pixel is drawn one device pixel wide, as Flash draws it
 * (docs/ui.md section 4.1). A frame's image is nine-sliced to whole pixels (`frameSvg`).
 */
export function installGameUi(
  ui: GameUi,
  root: HTMLElement,
  pixelRatio: number,
  base: string,
): void {
  for (const frame of ui.frames) {
    const property = frameProperty(frame.name);
    const svg = frameSvg(frame, ui.images, 1 / pixelRatio);
    root.style.setProperty(property, `url("${svgUrl(svg)}")`);
    root.style.setProperty(`${property}-slice`, String(frame.slice));
  }
  for (const { name, href } of ui.bitmaps) {
    root.style.setProperty(`--w3-bitmap-${kebab(name)}`, `url("${base}${href}")`);
  }
}

/**
 * A symbol drawn by the canvas as the pins are (`drawPinSymbol`), at `pixelRatio` device pixels per
 * stage pixel, as a PNG data URL. A bitmap is sampled bilinearly without mipmaps, as the game
 * samples its one-mip textures, and a clipped bitmap's edge extended (docs/ui.md section 7.5),
 * where Chromium draws an SVG's image mipmapped; edges are anti-aliased as the pins' and the
 * model renderer's are.
 */
function canvasUrl(
  layers: ReadonlyArray<PinLayer>,
  viewBox: PinSymbol["viewBox"],
  pictures: GameUi["pictures"],
  pixelRatio: number,
): string {
  const [x, y, width, height] = viewBox;
  const perTwip = pixelRatio / TWIPS_PER_PIXEL;
  const canvas = canvasOf(Math.round(width * perTwip), Math.round(height * perTwip));
  const context = context2d(canvas);
  context.setTransform(perTwip, 0, 0, perTwip, -x * perTwip, -y * perTwip);
  drawPinSymbol(context, layers, pixelRatio, pictures, undefined);
  return canvas.toDataURL("image/png");
}

/** A symbol drawn as an image: its PNG as a data URL, and its size in stage pixels. */
export interface SymbolImage {
  readonly src: string;
  readonly width: number;
  readonly height: number;
}

/**
 * Each symbol of `ui` drawn once, by name, at the device pixel ratio, with a line at least one
 * device pixel wide. Its box is rounded up to whole stage pixels, the drawing keeping its place and
 * size inside it: Chromium paints an image of a fractional CSS size stretched to whole CSS px. An
 * image sized apart from that box stretches it, as the feature card's title band does on phones.
 */
export const symbolImages = (ui: GameUi, pixelRatio: number): ReadonlyMap<string, SymbolImage> =>
  new Map(
    ui.symbols.map((symbol) => {
      const [x, y, width, height] = symbol.viewBox;
      const wholeWidth = Math.ceil(width / TWIPS_PER_PIXEL);
      const wholeHeight = Math.ceil(height / TWIPS_PER_PIXEL);
      const viewBox = [x, y, wholeWidth * TWIPS_PER_PIXEL, wholeHeight * TWIPS_PER_PIXEL] as const;
      return [
        symbol.name,
        {
          src: canvasUrl(symbol.layers, viewBox, ui.pictures, pixelRatio),
          width: wholeWidth,
          height: wholeHeight,
        },
      ];
    }),
  );

/** The drawn symbols; `undefined` while they load or after a failure. */
export const GameUiContext = createContext<ReadonlyMap<string, SymbolImage> | undefined>(undefined);

/** A symbol of the game's interface at its size times `scale`; nothing while it loads or when the file lacks it. */
export function GameSymbol(props: {
  readonly name: UiSymbolName;
  readonly scale?: number;
  readonly className?: string;
}): ReactNode {
  const symbol = use(GameUiContext)?.get(props.name);
  if (symbol === undefined) return null;
  const scale = props.scale ?? 1;
  return (
    <img
      alt=""
      aria-hidden="true"
      src={symbol.src}
      width={symbol.width * scale}
      height={symbol.height * scale}
      className={cn("block max-w-none", props.className)}
    />
  );
}

const fetchImage = async (url: string): Promise<Blob> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return response.blob();
};

// The elements file and its PNGs; every property stays unset after a failure. A failure of the
// entry is shown by the page that reads it, so only a failure of this file or a PNG is logged.
const gameUiAtom = atlasRuntime.atom((get) =>
  Effect.gen(function* () {
    yield* get.result(entryAtom);
    return yield* Effect.gen(function* () {
      const file = yield* get.result(uiElementsAtom);
      if (file === undefined) return undefined;
      return yield* Effect.tryPromise(() => loadGameUi(file, import.meta.env.BASE_URL, fetchImage));
    }).pipe(Effect.tapCause((cause) => Effect.logError("the interface elements", cause)));
  }),
);

/** Calls `onChange` when the device pixel ratio changes, from a query on the current one. */
function subscribePixelRatio(onChange: () => void): () => void {
  let query: MediaQueryList | undefined;
  const listen = (): void => {
    query?.removeEventListener("change", changed);
    query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener("change", changed);
  };
  const changed = (): void => {
    listen();
    onChange();
  };
  listen();
  return () => query?.removeEventListener("change", changed);
}

const pixelRatio = (): number => window.devicePixelRatio;

/** The device pixel ratio, rendering again when it changes (page zoom, another screen). */
export const usePixelRatio = (): number => useSyncExternalStore(subscribePixelRatio, pixelRatio);

/** Loads the game's interface elements, installs the frames and bitmaps on the page, and gives the symbols to `GameSymbol`. */
export function GameUiProvider(props: { readonly children: ReactNode }): ReactNode {
  const ui = successOf(useDataAtom(gameUiAtom));
  const ratio = usePixelRatio();
  useEffect(() => {
    if (ui !== undefined) {
      installGameUi(ui, document.documentElement, ratio, import.meta.env.BASE_URL);
    }
  }, [ui, ratio]);
  return (
    <GameUiContext value={ui === undefined ? undefined : symbolImages(ui, ratio)}>
      {props.children}
    </GameUiContext>
  );
}
