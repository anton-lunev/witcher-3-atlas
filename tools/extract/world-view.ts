// The world view (docs/ui.md section 6.16, docs/data-sources.md, World view): the universe map of
// the world map movie, its backdrop and the hubs on it, each hub joined to the region of the area
// whose `flashAreaName` names it.
import { posix } from "node:path";
import { Schema } from "effect";
import {
  type RegionId,
  type SourceRef,
  type WorldArt,
  type WorldHub,
  WorldViewFile,
} from "../../src/data/schema.ts";
import { writeHashed } from "../hash.ts";
import { ArtWriter } from "./art.ts";
import { stableJson } from "./json.ts";
import { PinLayer } from "./model.ts";
import {
  type FrameWalkOptions,
  type PinBitmaps,
  type PinSources,
  PIN_MOVIE,
  TWIPS_PER_PIXEL,
  findPlacement,
  loadMovie,
  walkFrame,
} from "./pin-symbols.ts";
import { type MapSettings, readMapSettings, readMaxZoom } from "./map-settings.ts";
import { type AreaRecord, type RegionSource, regionIdFor } from "./regions.ts";
import type { ExtractContext } from "./run.ts";
import { pureBitmap, type SvgBitmap, wholeView } from "./svg.ts";
import { type SwfFrame, type SwfMatrix, type SwfMovie, type SwfPlacement } from "./swf.ts";
import { applyMatrix, rounded } from "./swf-shapes.ts";
import { WorldViewMissing } from "./errors.ts";

/** The sprite that holds the backdrop and the hubs, at the stage's scale of the game's universe map. */
export const UNIVERSE_CLASS = "UniverseMapContainer";
/** The backdrop's sprite: the continent picture placed as an external image, and its darkened edges. */
export const BACKDROP_CLASS = "UniverseMapImageRef";
/** The prefix of a hub sprite's class, such as `Hub_Novigrad`. */
export const HUB_CLASS_PREFIX = "Hub_";
/** A hub icon's frame at rest (`UniverseArea.as`); the page draws the `active` frame with CSS. */
export const HUB_FRAMES = { rest: "inactive" } as const;

// The hub names `MapMenu.as` gives the two instances whose name is not their hub's in snake case.
const HUB_NAMES: ReadonlyMap<string, string> = new Map([
  ["mcWyzima", "wyzima_castle"],
  ["mcToussaint", "bob"],
]);

// mapMenu.ws GetAreaDefaultPosition: the hub map's position, in map units, where the game opens these areas.
const AREA_POSITIONS: ReadonlyMap<string, readonly [number, number]> = new Map([
  ["AN_NMLandNovigrad", [-150, 450]],
  ["AN_Velen", [-300, -100]],
]);

// Flash keeps the text of a field 2 px inside its bounds.
const TEXT_GUTTER = 40;

/** The hub an instance of a hub sprite shows: `mcNoMansLand` is `no_mans_land`. */
export function hubName(instance: string | undefined): string | undefined {
  if (instance === undefined) return undefined;
  const named = HUB_NAMES.get(instance);
  if (named !== undefined) return named;
  const own = /^mc([A-Z][A-Za-z0-9]*)$/.exec(instance)?.[1];
  return own?.replaceAll(/(?<=[a-z0-9])([A-Z])/g, "_$1").toLowerCase();
}

/** A walked picture: its layers and its view box in twips. */
export interface WorldPicture {
  readonly layers: ReadonlyArray<PinLayer>;
  readonly viewBox: readonly [number, number, number, number];
}

export interface WorldHubModel {
  readonly hub: string;
  readonly region: RegionId;
  readonly area: string;
  readonly nameKey: string | undefined;
  readonly rest: WorldPicture;
  readonly label: {
    readonly box: readonly [number, number, number, number];
    readonly align: "left" | "right";
    readonly size: number;
  };
}

export interface WorldViewModel {
  readonly backdrop: WorldPicture;
  readonly edge: WorldPicture;
  readonly hubs: ReadonlyArray<WorldHubModel>;
  /** The hubs of the movie whose world the build lacks, by hub name. */
  readonly omitted: ReadonlyArray<string>;
  readonly pixels: PinBitmaps;
}

const labelled = (frames: ReadonlyArray<SwfFrame>, label: string): SwfFrame | undefined =>
  frames.find((frame) => frame.label === label);

const firstFrame = (): undefined => undefined;

const decodeLayers = Schema.decodeSync(Schema.Array(PinLayer));

const px = (twips: number): number => rounded(twips / TWIPS_PER_PIXEL, 2);

const scaleOf = (matrix: SwfMatrix): number =>
  Math.sqrt(Math.abs(matrix.a * matrix.d - matrix.b * matrix.c));

/**
 * The region page's camera for a hub map opened at `position` (map units, the map container's x and
 * y, `HubMap.as` `CenterOnPosition`) and scale `maxZoom`: a map unit is `worldSize` / (2 ×
 * `mapTextureSize`) metres (`WorldXToMapX`), the container's x is minus the centre's, its y the
 * centre's, and one screen px at the 1920 × 1080 stage is one CSS px. Rounded as the URL's camera.
 */
export function hubCamera(
  position: readonly [number, number],
  settings: Pick<MapSettings, "worldSize" | "mapTextureSize">,
  maxZoom: number,
): { readonly x: number; readonly y: number; readonly res: number } {
  const metres = settings.worldSize / (2 * settings.mapTextureSize);
  const tenth = (value: number): number => Math.round(value * 10) / 10 + 0;
  return {
    x: tenth(-position[0] * metres),
    y: tenth(position[1] * metres),
    res: Number((metres / maxZoom).toPrecision(3)),
  };
}

// A text field's alignment (DefineEditText: 0 left, 1 right, 2 centre, 3 justify); the page draws
// the first two, the only ones the game's hub labels use.
const LABEL_ALIGN: Readonly<Record<number, "left" | "right">> = { 0: "left", 1: "right" };

/**
 * The world view of `movie` by the rules of docs/data-sources.md, World view: the backdrop's two
 * placements, and per hub sprite of the universe map its icon at rest and its label, joined
 * to the first area of `areas` with that `flashAreaName` whose world is in the build. Pictures are
 * in the universe map's twips. Throws `WorldViewMissing` with the reason when a part is not found.
 */
export function worldView(
  movie: SwfMovie,
  sources: PinSources,
  areas: ReadonlyArray<AreaRecord>,
): WorldViewModel {
  const classOf = new Map([...movie.classes].map(([name, id]) => [id, name]));
  const containerId = movie.classes.get(UNIVERSE_CLASS);
  const container = containerId === undefined ? undefined : movie.characters.get(containerId);
  if (container?.kind !== "sprite")
    throw new WorldViewMissing({ reason: `no class ${UNIVERSE_CLASS}` });
  const display = container.frames[0]?.display ?? [];
  const pixels = new Map<string, SvgBitmap>();

  const walk = (placement: SwfPlacement, name: string, options: FrameWalkOptions): WorldPicture => {
    const walked = walkFrame(movie, [placement], sources, options);
    if ("skipped" in walked)
      throw new WorldViewMissing({ reason: `${name} skipped: ${walked.skipped}` });
    for (const [key, bitmap] of walked.bitmaps) pixels.set(key, bitmap);
    return { layers: decodeLayers(walked.layers), viewBox: walked.viewBox };
  };
  const child = (
    parent: SwfPlacement,
    name: string,
    test: (path: ReadonlyArray<string>, placement: SwfPlacement) => boolean,
  ): SwfPlacement => {
    const found = findPlacement(movie, [parent], test, firstFrame);
    if (found === undefined) throw new WorldViewMissing({ reason: `no ${name}` });
    return found;
  };

  const ref = display.find((placement) => classOf.get(placement.characterId) === BACKDROP_CLASS);
  if (ref === undefined)
    throw new WorldViewMissing({ reason: `no placement of ${BACKDROP_CLASS}` });
  const plain: FrameWalkOptions = { allowAlpha: true, dropText: true };
  const backdrop = walk(
    child(
      ref,
      "backdrop image",
      (path, placement) =>
        path.length === 2 &&
        movie.characters.get(placement.characterId) === undefined &&
        movie.externalImages.has(placement.characterId),
    ),
    "backdrop",
    plain,
  );
  const edge = walk(
    child(
      ref,
      "backdrop edge",
      (path, placement) =>
        path.length === 2 && movie.characters.get(placement.characterId)?.kind === "shape",
    ),
    "backdrop edge",
    plain,
  );

  const hubs: Array<WorldHubModel> = [];
  const omitted: Array<string> = [];
  for (const placement of display) {
    if (classOf.get(placement.characterId)?.startsWith(HUB_CLASS_PREFIX) !== true) continue;
    const hub = hubName(placement.name);
    if (hub === undefined)
      throw new WorldViewMissing({ reason: `no hub name for ${placement.name ?? "#"}` });
    const area = areas.find((each) => each.flashAreaName === hub && each.worldFound);
    if (area === undefined) {
      omitted.push(hub);
      continue;
    }
    const icon = child(
      placement,
      `${hub} icon`,
      (path) => path.length === 2 && path[1] === "mcIcon",
    );
    const iconSprite = movie.characters.get(icon.characterId);
    const picture = (label: string): WorldPicture => {
      if (iconSprite?.kind !== "sprite" || labelled(iconSprite.frames, label) === undefined) {
        throw new WorldViewMissing({ reason: `${hub} icon has no frame ${label}` });
      }
      return walk(icon, `${hub} ${label}`, {
        ...plain,
        spriteFrame: (frames, path) => (path.length === 1 ? labelled(frames, label) : undefined),
      });
    };
    const labelPlacement = child(
      placement,
      `${hub} label`,
      (path) => path.length === 2 && path[1] === "tfLabel",
    );
    const field = movie.characters.get(labelPlacement.characterId);
    if (field?.kind !== "text")
      throw new WorldViewMissing({ reason: `${hub} label is not a text field` });
    const align = LABEL_ALIGN[field.align];
    if (align === undefined) {
      throw new WorldViewMissing({
        reason: `${hub} label has alignment ${field.align}, not left or right`,
      });
    }
    const { matrix } = labelPlacement;
    const [left, top] = applyMatrix(
      matrix,
      field.bounds.xMin + TEXT_GUTTER + field.leftMargin,
      field.bounds.yMin + TEXT_GUTTER,
    );
    const [right, bottom] = applyMatrix(
      matrix,
      field.bounds.xMax - TEXT_GUTTER,
      field.bounds.yMax - TEXT_GUTTER,
    );
    hubs.push({
      hub,
      region: regionIdFor(posix.basename(area.worldPath, ".w2w")),
      area: area.areaName,
      nameKey: area.nameKey,
      rest: picture(HUB_FRAMES.rest),
      label: {
        box: [px(left), px(top), px(right - left), px(bottom - top)],
        align,
        size: px(field.height * scaleOf(matrix)),
      },
    });
  }
  return { backdrop, edge, hubs, omitted, pixels };
}

/** The box of a picture in stage px: its view box's origin, and its size in whole CSS px. */
const boxOf = ({ viewBox }: WorldPicture): WorldArt["box"] => {
  const { width, height } = wholeView(viewBox, 1, 1);
  return [px(viewBox[0]), px(viewBox[1]), width, height];
};

/** The union of `boxes`, in stage px. */
function union(
  boxes: ReadonlyArray<readonly [number, number, number, number]>,
): readonly [number, number, number, number] {
  const left = Math.min(...boxes.map(([x]) => x));
  const top = Math.min(...boxes.map(([, y]) => y));
  const right = Math.max(...boxes.map(([x, , width]) => x + width));
  const bottom = Math.max(...boxes.map(([, y, , height]) => y + height));
  return [left, top, rounded(right - left, 2), rounded(bottom - top, 2)];
}

const encodeFile = Schema.encodeSync(WorldViewFile);

/**
 * The world view stage: reads the universe map of the world map movie, writes its pictures
 * (`ArtWriter.picture`) and its index to `context.dataDir`, adds the coverage rows, and returns the
 * index's name; `undefined`, with an unresolved row, when the game has no movie, the movie no
 * universe map, or no hub's world is in the build. `totals` are each region's counts for its hubs.
 */
export async function buildWorldView(
  context: ExtractContext,
  areas: ReadonlyArray<AreaRecord>,
  regions: ReadonlyArray<RegionSource>,
  totals: ReadonlyMap<RegionId, NonNullable<WorldHub["totals"]>> = new Map(),
): Promise<string | undefined> {
  const { game, coverage } = context;
  const unresolved = (reason: string): undefined => {
    coverage.unresolved({
      kind: "world-view",
      reference: `${PIN_MOVIE}#${UNIVERSE_CLASS}`,
      reason,
    });
    return undefined;
  };
  if (game.find(PIN_MOVIE) === undefined) {
    return unresolved("the world map movie is not in any bundle; the start page lists the regions");
  }
  const { movie, textures, source } = loadMovie(game, PIN_MOVIE);
  let model: WorldViewModel;
  try {
    model = worldView(movie, { textures }, areas);
  } catch (error) {
    if (!(error instanceof WorldViewMissing)) throw error;
    return unresolved(`${error.reason}; the start page lists the regions`);
  }
  coverage.source({
    family: "world-view-hubs",
    found: model.hubs.length + model.omitted.length,
    emitted: model.hubs.length,
    skipped: [{ reason: "world not in the build", count: model.omitted.length }],
  });
  if (model.hubs.length === 0) {
    return unresolved("no hub's world is in the build; the start page lists the regions");
  }
  return writeWorldView(context, model, source, regions, totals);
}

/** The backdrop, one bitmap, as a painting (`ArtWriter.painting`) over its box. */
async function painting(writer: ArtWriter, model: WorldViewModel): Promise<WorldArt> {
  const image = pureBitmap(model.backdrop.layers);
  const bitmap = image === undefined ? undefined : model.pixels.get(image.bitmap);
  if (bitmap === undefined) throw new Error("the world view's backdrop is not one bitmap");
  return {
    files: await writer.painting("ui", "world-backdrop", bitmap),
    box: boxOf(model.backdrop),
  };
}

async function writeWorldView(
  context: ExtractContext,
  model: WorldViewModel,
  source: SourceRef,
  regions: ReadonlyArray<RegionSource>,
  totals: ReadonlyMap<RegionId, NonNullable<WorldHub["totals"]>>,
): Promise<string> {
  const cameraOf = (hub: WorldHubModel) => {
    const position = AREA_POSITIONS.get(hub.area);
    const region = regions.find((each) => each.id === hub.region);
    if (position === undefined || region === undefined) return undefined;
    const settings = readMapSettings(context.game, region);
    const maxZoom = readMaxZoom(context.game, region.areaNames);
    return settings === undefined || maxZoom === undefined || maxZoom <= 0
      ? undefined
      : hubCamera(position, settings, maxZoom);
  };
  const writer = new ArtWriter(context.dataDir);
  const art = async (stem: string, picture: WorldPicture): Promise<WorldArt> => ({
    files: await writer.picture(
      "ui",
      stem,
      picture.layers,
      (ratio) => wholeView(picture.viewBox, 1, ratio),
      model.pixels,
    ),
    box: boxOf(picture),
  });
  const hubs = await Promise.all(
    model.hubs.map(async (each) => {
      const { hub, region, nameKey, rest, label } = each;
      // The game's label is `map_location_<hub>` (UniverseArea.as); the area's name where the table lacks it.
      const nameStringId =
        context.useKey(`map_location_${hub}`) ??
        (nameKey === undefined ? undefined : context.useKey(nameKey));
      const camera = cameraOf(each);
      const counts = totals.get(region);
      return {
        hub,
        region,
        ...(nameStringId === undefined ? {} : { nameStringId }),
        rest: await art(`world-${hub}-rest`, rest),
        label,
        ...(counts === undefined ? {} : { totals: counts }),
        ...(camera === undefined ? {} : { camera }),
      };
    }),
  );
  const file = encodeFile({
    source,
    view: union(hubs.map((hub) => hub.rest.box)),
    backdrop: await painting(writer, model),
    edge: await art("world-edge", model.edge),
    hubs,
  });
  return writeHashed(context.dataDir, "world-view", "json", stableJson(file));
}
