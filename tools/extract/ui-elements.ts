import { Order, Schema } from "effect";
import {
  type SourceRef,
  UiBitmap,
  UiElementsFile,
  UiFrame,
  UiSymbol,
} from "../../src/data/schema.ts";
import type { UiBitmapName, UiSymbolName } from "../../src/ui/ui-element-names.ts";
import { writeHashed } from "../hash.ts";
import { stableJson } from "./json.ts";
import {
  type FrameWalkOptions,
  PIN_MOVIE,
  type PinBitmap,
  type PinSources,
  TWIPS_PER_PIXEL,
  distinctBitmaps,
  findPlacement,
  hex,
  loadMovie,
  walkFrame,
  writeBitmaps,
} from "./pin-symbols.ts";
import type { ExtractContext } from "./run.ts";
import type { SwfFrame, SwfMovie } from "./swf.ts";
import { rounded } from "./swf-shapes.ts";

/** The menu movies the interface elements are read from, by the name `UI_ELEMENTS` uses. */
export const UI_MOVIES: Readonly<Record<"worldmap" | "overlay" | "common", string>> = {
  worldmap: PIN_MOVIE,
  overlay: "gameplay/gui_new/swf/overlay/panel_overlay.redswf",
  common: "gameplay/gui_new/swf/common/panel_common.redswf",
};

export interface UiElementSource {
  /** The sprite of this SymbolClass name; the movie's root timeline when absent. */
  readonly className?: string;
  /** The frame of that sprite (frame 0 when absent). */
  readonly label?: string;
  /** Inside it, the first placement in depth order whose path, joined with "/", matches. */
  readonly child?: RegExp;
  /** That placement's sprite, at the frame with this label; a placement whose sprite has no such frame does not match. */
  readonly childLabel?: string;
  /**
   * The search for `child` passes through a sprite whose path matches one of these at the frame
   * with its label, and through any other sprite at its frame labelled `up`.
   */
  readonly frames?: ReadonlyArray<readonly [RegExp, string]>;
}

export interface UiElementEntry {
  readonly name: string;
  readonly kind: "frame" | "symbol" | "bitmap";
  readonly movie: keyof typeof UI_MOVIES;
  readonly source: UiElementSource;
  /** Keeps the placements whose path, joined with "/", matches one of these, with everything under them; all when absent. */
  readonly keep?: ReadonlyArray<RegExp>;
  /** Leaves out the fills of this colour and alpha (`#rrggbbaa`): a frame whose panel fill is the host's background. */
  readonly withoutFill?: string;
  /** Keeps only the paints of this colour (`#rrggbb`). */
  readonly onlyColour?: string;
  /** The size in stage pixels; another size is a finding. */
  readonly size: readonly [number, number];
  readonly slice?: number;
  readonly fill?: boolean;
}

/**
 * A row of `UI_ELEMENTS`. A symbol row's name is a `UiSymbolName` and a bitmap
 * row's a `UiBitmapName`, so a name the browser draws cannot be misspelled in
 * the table, and a frame row has a slice; `uiElements` and the tests take any
 * `UiElementEntry`.
 */
export type UiElementRow = UiElementEntry &
  (
    | { readonly kind: "symbol"; readonly name: UiSymbolName }
    | { readonly kind: "bitmap"; readonly name: UiBitmapName }
    | { readonly kind: "frame"; readonly slice: number }
  );

/** The placements named `name`, with everything under them. */
const named = (name: string): RegExp => new RegExp(`^${name}(/|$)`);

/**
 * The elements Plan 04 uses. Sizes are stage pixels of the 1920 × 1080 stage,
 * as the extractor reads them from build 5.0.0.1145604. The sources of
 * `frameKey`, `legendDisabled`, `changeArrow`, `tabSelectedBand` and
 * `tabIconMap`, and the sizes of `frameDialog`, `mapLegendArrow*` and
 * `pinGlow`, were checked against that build and differ from the prototype's
 * table.
 */
export const UI_ELEMENTS: ReadonlyArray<UiElementRow> = [
  {
    name: "frameMap",
    kind: "frame",
    movie: "worldmap",
    source: { child: /^mcWorldMapButton\/mcBackground$/ },
    withoutFill: "#0e0d0ce5",
    size: [283.2, 58.15],
    slice: 8,
  },
  {
    name: "frameSelectMap",
    kind: "frame",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", child: /^mcSelectionAnim$/ },
    size: [348.3, 35.84],
    slice: 9,
  },
  {
    name: "frameKey",
    kind: "frame",
    movie: "worldmap",
    // The key cap as the button hint places it, at 0.75.
    source: { className: "InputFeedbackButtonRef", label: "up", child: /^mcKeyboardIcon$/ },
    size: [37.58, 31.52],
    slice: 8,
    fill: true,
  },
  {
    name: "frameDialog",
    kind: "frame",
    movie: "overlay",
    source: { className: "ConfirmationPopupRef" },
    keep: [named("mcBackground")],
    onlyColour: "#423831",
    // The prototype says 252.65. Once `onlyColour` leaves a paint out, the bounds come from the
    // kept layers' path data, and a stroke adds half its width.
    size: [513.55, 252.74],
    slice: 12,
  },
  {
    name: "frameInputArea",
    kind: "frame",
    movie: "overlay",
    source: { className: "ConfirmationPopupRef" },
    keep: [named("mcInputBackground")],
    onlyColour: "#241d17",
    size: [340.75, 49.45],
    slice: 9,
  },
  {
    name: "frameInput",
    kind: "frame",
    movie: "overlay",
    source: { className: "MC_TextInput" },
    keep: [named("mcBorder")],
    size: [299.99, 50],
    slice: 8,
  },
  {
    name: "frameCheckRow",
    kind: "frame",
    movie: "overlay",
    source: { className: "ModuleFilters_CheckboxListItem", label: "selected_up" },
    keep: [named("mcSelection")],
    size: [759.83, 42.3],
    slice: 9,
  },
  {
    name: "legendArrowLeft",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", label: "up" },
    keep: [/ArrowLeft/],
    size: [24.75, 24.75],
  },
  {
    name: "legendArrowRight",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", label: "up" },
    keep: [/ArrowRight/],
    size: [24.75, 24.75],
  },
  {
    name: "legendDisabled",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "HubMapPinCategoryListRendererRef", label: "up" },
    keep: [/mcDisabled/],
    size: [17, 17],
  },
  {
    name: "mapCategoryArrowLeft",
    kind: "symbol",
    movie: "worldmap",
    source: { child: /^mcHubMapPinPanel\/mcHubMapPinCategoryButton\/mcArrowLeft$/ },
    size: [35.35, 33.25],
  },
  {
    name: "mapCategoryArrowRight",
    kind: "symbol",
    movie: "worldmap",
    source: { child: /^mcHubMapPinPanel\/mcHubMapPinCategoryButton\/mcArrowRight$/ },
    size: [35.35, 33.25],
  },
  {
    name: "mapLegendArrowUp",
    kind: "symbol",
    movie: "worldmap",
    source: { child: /^mcHubMapPinPanel\/mcHubMapPinArrowUp$/ },
    size: [38.95, 24],
  },
  {
    name: "mapLegendArrowDown",
    kind: "symbol",
    movie: "worldmap",
    source: { child: /^mcHubMapPinPanel\/mcHubMapPinArrowDown$/ },
    size: [38.95, 24],
  },
  {
    name: "tooltipDelimiter",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "TooltipMap" },
    keep: [named("delimiterLine")],
    size: [615.25, 42.9],
  },
  {
    name: "pinGlow",
    kind: "symbol",
    movie: "worldmap",
    source: { className: "PinGlow" },
    size: [33.85, 33.85],
  },
  {
    name: "checkOff",
    kind: "symbol",
    movie: "overlay",
    source: { className: "ModuleFilters_CheckboxListItem", child: /./, childLabel: "off" },
    size: [33, 31.5],
  },
  {
    name: "checkOn",
    kind: "symbol",
    movie: "overlay",
    source: { className: "ModuleFilters_CheckboxListItem", child: /./, childLabel: "on" },
    size: [33, 31.5],
  },
  {
    name: "dialogHeader",
    kind: "symbol",
    movie: "overlay",
    source: { className: "ConfirmationPopupRef" },
    keep: [named("mcHeader")],
    size: [512, 64],
  },
  {
    name: "changeArrow",
    kind: "symbol",
    movie: "common",
    source: { className: "btnChangeMenu", label: "up" },
    // The arrow without the button's transparent hit box.
    keep: [named("#3")],
    size: [29, 26],
  },
  {
    name: "tabSelectedBand",
    kind: "symbol",
    movie: "common",
    // The tab the top bar places, at the bar's scale 0.552.
    source: { child: /^mcPlayerDetails\/mcTopBar\/mcTestElem$/, childLabel: "selected_up" },
    keep: [named("mcTestElem/#2")],
    size: [121.03, 76.19],
  },
  {
    name: "tabIconMap",
    kind: "symbol",
    movie: "common",
    // The Map icon as the placed tab draws it at rest: the bar's scale and the tab's colour transform.
    source: { child: /^mcPlayerDetails\/mcTopBar\/mcTestElem\/mcIcon$/, childLabel: "MapMenu" },
    size: [46.93, 46.93],
  },
  {
    name: "tabIconMapSelected",
    kind: "symbol",
    movie: "common",
    // The selected tab's icon: another sprite, whose 78 px bitmap at scale 1.0897 and colour
    // multiply 0 draws black at the at-rest icon's size.
    source: {
      child: /^mcPlayerDetails\/mcTopBar\/mcTestElem\/mcIcon$/,
      childLabel: "MapMenu",
      frames: [[/^mcPlayerDetails\/mcTopBar\/mcTestElem$/, "selected_up"]],
    },
    size: [46.93, 46.93],
  },
  {
    name: "vignette",
    kind: "bitmap",
    movie: "worldmap",
    source: { child: /^#182$/ },
    size: [2930.5, 1053.5],
  },
];

/** A movie of `UI_MOVIES` and what its bitmap fills draw from. */
export interface UiMovie {
  readonly movie: SwfMovie;
  readonly sources: PinSources;
}

export interface UiElementSet {
  readonly frames: ReadonlyArray<UiFrame>;
  readonly symbols: ReadonlyArray<UiSymbol>;
  readonly bitmaps: ReadonlyArray<UiBitmap>;
  /** The PNGs of every element's Image layers, distinct and sorted by href. */
  readonly imageFiles: ReadonlyArray<PinBitmap>;
  readonly missing: ReadonlyArray<{
    readonly movie: string;
    readonly name: string;
    readonly reason: string;
  }>;
}

const BITMAP_STEM = "ui-bitmap";
/** How close a view box must come to the table's size, in stage pixels. */
const SIZE_TOLERANCE = 0.05;

const byName = Order.mapInput(Order.String, (element: { readonly name: string }) => element.name);
const decodeFrame = Schema.decodeSync(UiFrame);
const decodeSymbol = Schema.decodeSync(UiSymbol);
const decodeBitmap = Schema.decodeSync(UiBitmap);

const labelled = (frames: ReadonlyArray<SwfFrame>, label: string): SwfFrame | undefined =>
  frames.find((frame) => frame.label === label);

/** A nested sprite is drawn at its frame labelled `up` when it has one, as the menus show it at rest. */
const atRest = (frames: ReadonlyArray<SwfFrame>): SwfFrame | undefined => labelled(frames, "up");

/** What `entry` draws in `movie`, before its size is checked; a reason when it cannot be found or drawn. */
function walkEntry(
  { movie, sources }: UiMovie,
  entry: UiElementEntry,
): ReturnType<typeof walkFrame> | { readonly reason: string } {
  const { className, label, child, childLabel, frames: searchFrames = [] } = entry.source;
  const id = className === undefined ? undefined : movie.classes.get(className);
  const character = id === undefined ? undefined : movie.characters.get(id);
  if (className !== undefined && character?.kind !== "sprite") {
    return { reason: `no class ${className}` };
  }
  const frames = character?.kind === "sprite" ? character.frames : movie.root;
  const frame = label === undefined ? frames[0] : labelled(frames, label);
  if (frame === undefined) {
    return { reason: `no frame ${label ?? 0}` };
  }
  let display = frame.display;
  if (child !== undefined) {
    const found = findPlacement(
      movie,
      display,
      (path, placement) => {
        if (!child.test(path.join("/"))) return false;
        if (childLabel === undefined) return true;
        const placed = movie.characters.get(placement.characterId);
        return placed?.kind === "sprite" && labelled(placed.frames, childLabel) !== undefined;
      },
      (spriteFrames, path) => {
        const joined = path.join("/");
        const searched = searchFrames.find(([pattern]) => pattern.test(joined));
        return labelled(spriteFrames, searched?.[1] ?? "up");
      },
    );
    if (found === undefined) {
      return {
        reason: `no child matches ${child}${childLabel === undefined ? "" : ` with a frame ${childLabel}`}`,
      };
    }
    display = [found];
  }
  let matched = entry.keep === undefined;
  const { keep, withoutFill, onlyColour } = entry;
  const options: FrameWalkOptions = {
    allowAlpha: true,
    dropText: true,
    bitmapStem: BITMAP_STEM,
    // The found child is the walk's one placement: it is drawn at `childLabel`.
    spriteFrame: (spriteFrames, path) =>
      childLabel !== undefined && path.length === 1
        ? labelled(spriteFrames, childLabel)
        : atRest(spriteFrames),
    ...(keep === undefined
      ? {}
      : {
          keep: (path) => {
            const joined = path.join("/");
            const kept = keep.some((pattern) => pattern.test(joined));
            matched ||= kept;
            return kept;
          },
        }),
    ...(withoutFill === undefined && onlyColour === undefined
      ? {}
      : {
          paint: (rgba, kind) =>
            !(
              kind === "fill" &&
              `${hex(rgba)}${rgba[3].toString(16).padStart(2, "0")}` === withoutFill
            ) &&
            (onlyColour === undefined || hex(rgba) === onlyColour),
        }),
  };
  const walked = walkFrame(movie, display, sources, options);
  if (!matched) {
    return { reason: `nothing matches ${(keep ?? []).join(", ")}` };
  }
  return walked;
}

/**
 * The interface elements of `entries` found in `movies` (keyed by depot path),
 * by the rules of the plan task "Interface elements from the menu movies":
 * each is located by its source, walked, and kept when its view box has the
 * entry's size; otherwise it is missing with the reason. Results are sorted
 * by name.
 */
export function uiElements(
  movies: ReadonlyMap<string, UiMovie>,
  entries: ReadonlyArray<UiElementEntry>,
): UiElementSet {
  const frames: Array<UiFrame> = [];
  const symbols: Array<UiSymbol> = [];
  const bitmaps: Array<UiBitmap> = [];
  const imageFiles: Array<PinBitmap> = [];
  const missing: Array<UiElementSet["missing"][number]> = [];
  for (const entry of entries) {
    const file = UI_MOVIES[entry.movie];
    const movie = movies.get(file);
    if (movie === undefined) continue;
    const fail = (reason: string): void => {
      missing.push({ movie: file, name: entry.name, reason });
    };
    const walked = walkEntry(movie, entry);
    if ("reason" in walked) {
      fail(walked.reason);
      continue;
    }
    if ("skipped" in walked) {
      fail(`skipped: ${walked.skipped}`);
      continue;
    }
    // The size is the exact bounds of the kept layers; the view box is those bounds rounded out
    // to whole twips, up to 0.1 px larger, and is what the browser draws.
    const { layers, bounds, viewBox } = walked;
    const [width, height] = [
      rounded((bounds.xMax - bounds.xMin) / TWIPS_PER_PIXEL, 2),
      rounded((bounds.yMax - bounds.yMin) / TWIPS_PER_PIXEL, 2),
    ];
    const [expectedWidth, expectedHeight] = entry.size;
    if (
      Math.abs(width - expectedWidth) > SIZE_TOLERANCE ||
      Math.abs(height - expectedHeight) > SIZE_TOLERANCE
    ) {
      fail(`size ${width} × ${height}, expected ${expectedWidth} × ${expectedHeight}`);
      continue;
    }
    switch (entry.kind) {
      case "frame":
        frames.push(
          decodeFrame({
            name: entry.name,
            viewBox,
            slice: entry.slice ?? 0,
            fill: entry.fill ?? false,
            layers,
          }),
        );
        imageFiles.push(...walked.bitmaps);
        break;
      case "symbol":
        symbols.push(decodeSymbol({ name: entry.name, viewBox, layers }));
        imageFiles.push(...walked.bitmaps);
        break;
      case "bitmap": {
        const images = layers.flatMap((layer) => (layer._tag === "Image" ? [layer] : []));
        const [image] = images;
        if (images.length !== 1 || image === undefined) {
          fail(`${images.length} Image layers, expected 1`);
          break;
        }
        const { href, width: imageWidth, height: imageHeight } = image;
        bitmaps.push(
          decodeBitmap({ name: entry.name, href, width: imageWidth, height: imageHeight }),
        );
        imageFiles.push(...walked.bitmaps);
        break;
      }
    }
  }
  return {
    frames: frames.toSorted(byName),
    symbols: symbols.toSorted(byName),
    bitmaps: bitmaps.toSorted(byName),
    imageFiles: distinctBitmaps(imageFiles),
    missing: missing.toSorted(byName),
  };
}

const encodeFile = Schema.encodeSync(UiElementsFile);

/**
 * The interface elements stage: reads the menu movies of `UI_MOVIES` the game
 * has, writes the PNGs and the elements file to `context.dataDir`, adds the
 * coverage rows, and returns the elements file's name; `undefined`, writing
 * nothing, when no element was found.
 */
export function buildUiElements(
  context: ExtractContext,
  entries: ReadonlyArray<UiElementEntry> = UI_ELEMENTS,
): string | undefined {
  const { game, coverage } = context;
  const movies = new Map<string, UiMovie>();
  const sources: Array<SourceRef> = [];
  for (const file of Object.values(UI_MOVIES)) {
    if (game.find(file) === undefined) {
      coverage.unresolved({
        kind: "ui-elements",
        reference: file,
        reason: "not in any bundle; its elements are not drawn",
      });
      continue;
    }
    const { movie, textures, source } = loadMovie(game, file);
    movies.set(file, { movie, sources: { textures } });
    sources.push(source);
  }

  const found = entries.filter((entry) => movies.has(UI_MOVIES[entry.movie]));
  const set = uiElements(movies, found);
  for (const file of movies.keys()) {
    const reasons = set.missing.filter((each) => each.movie === file);
    if (reasons.length === 0) continue;
    coverage.unresolved({
      kind: "ui-elements",
      reference: file,
      reason: `missing ${reasons.map(({ name, reason }) => `${name}: ${reason}`).join("; ")}; not drawn`,
    });
  }
  const emitted = set.frames.length + set.symbols.length + set.bitmaps.length;
  coverage.source({ family: "ui-elements", found: found.length, emitted, skipped: [] });
  if (emitted === 0) {
    return undefined;
  }

  writeBitmaps(context.dataDir, BITMAP_STEM, set.imageFiles);
  const { frames, symbols, bitmaps } = set;
  return writeHashed(
    context.dataDir,
    "ui-elements",
    "json",
    stableJson(encodeFile({ sources, frames, symbols, bitmaps })),
  );
}
