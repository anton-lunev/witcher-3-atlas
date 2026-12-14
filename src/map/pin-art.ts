// Decoded up front because OpenLayers styles are synchronous. Kept out of the entry chunk.
import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import { useState } from "react";
import {
  atlasRuntime,
  entryAtom,
  featuresAtom,
  MANIFEST_IDLE,
  merchantsAtom,
  pinSymbolsAtom,
  regionAtom,
  successOf,
  uiElementsAtom,
  useDataAtom,
} from "../data/atlas-data.ts";
import type { PinArt, PinPicture, RegionId } from "../data/schema.ts";
import { artFile, artScale } from "../ui/gameUi.tsx";
import { disabledPinType } from "./pin-symbols.ts";

// What the map layers draw a pin with: a symbol's box and its map picture's size and anchor.
export interface MapSymbol {
  readonly viewBox: PinArt["viewBox"];
  readonly map: Pick<PinPicture, "width" | "height" | "anchor">;
}

export interface MapArt {
  readonly symbols: ReadonlyMap<string, MapSymbol>;
  readonly images: ReadonlyMap<string, HTMLImageElement | HTMLCanvasElement>;
  readonly loadImage?: (id: string) => HTMLCanvasElement | undefined;
  readonly onImageLoad?: (redraw: () => void) => () => void;
  readonly glow: { readonly picture: PinPicture; readonly image: HTMLImageElement } | undefined;
}

export interface PinArtSet extends MapArt {
  readonly symbols: ReadonlyMap<string, PinArt>;
  // Only the pictures of the region's pin types; SVGs are rasterised once to canvases.
  readonly images: ReadonlyMap<string, HTMLImageElement | HTMLCanvasElement>;
}

// Chromium re-rasterises SVG HTMLImageElements on every canvas drawImage; baking each SVG once at
// the map's pixel scale turns every pin draw into a GPU texture blit.
function rasterizeSvg(
  image: HTMLImageElement,
  picture: PinPicture,
  scale: number,
): HTMLCanvasElement {
  const width = Math.max(1, Math.round(picture.width * scale));
  const height = Math.max(1, Math.round(picture.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (context !== null) context.drawImage(image, 0, 0, width, height);
  return canvas;
}

export async function decodePinImage(path: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = `${import.meta.env.BASE_URL}${path}`;
  await image.decode();
  return image;
}

const pinArt = (id: RegionId, scale: number) =>
  atlasRuntime
    .atom((get) =>
      Effect.gen(function* () {
        // The page that reads the entry and the features shows their failure, so only the
        // pin files' failures are logged.
        yield* get.result(entryAtom);
        const { features } = yield* get.result(featuresAtom(id));
        const { manifest } = yield* get.result(regionAtom(id));
        const merchants =
          manifest.files.merchants === undefined
            ? undefined
            : yield* get.result(merchantsAtom(id)).pipe(Effect.orElseSucceed(() => undefined));
        return yield* Effect.gen(function* () {
          const file = yield* get.result(pinSymbolsAtom);
          if (file === undefined) return undefined;
          // Read before any picture loads: a dependency that settles later runs this atom again.
          const ui = yield* get
            .result(uiElementsAtom)
            .pipe(
              Effect.catch((error) =>
                Effect.logError(
                  "the interface elements; pins drawn without the selection glow",
                  error,
                ).pipe(Effect.as(undefined)),
              ),
            );
          const load = (picture: PinPicture) =>
            Effect.tryPromise(() => decodePinImage(artFile(picture.files, scale)));
          const loadPin = (picture: PinPicture) => {
            const path = artFile(picture.files, scale);
            return Effect.tryPromise(() => decodePinImage(path)).pipe(
              Effect.map((image) =>
                path.endsWith(".svg") ? rasterizeSvg(image, picture, scale) : image,
              ),
            );
          };
          const used = new Set(features.map((feature) => feature.pinType));
          if (
            manifest.files.featuredContainers !== undefined ||
            manifest.files.containers !== undefined
          ) {
            used.add("Container");
            used.add("HollowTree");
            used.add("Beehive");
            used.add("Corpse");
          }
          if (manifest.files.herbs !== undefined) used.add("Herb");
          if (manifest.files.quests !== undefined) {
            used.add("QuestAvailable");
            used.add("QuestAvailableHoS");
            used.add("QuestAvailableBaW");
          }
          for (const merchant of merchants?.merchants ?? []) {
            used.add(merchant.pinType);
          }
          for (const type of [...used]) used.add(disabledPinType(type));
          const images = yield* Effect.forEach(
            file.symbols.filter((symbol) => used.has(symbol.id)),
            (symbol) =>
              loadPin(symbol.map).pipe(Effect.map((image) => [symbol.id, image] as const)),
            { concurrency: "unbounded" },
          );
          const glowPicture = ui?.glow;
          const glow =
            glowPicture === undefined
              ? undefined
              : yield* load(glowPicture).pipe(
                  Effect.map((image) => ({ picture: glowPicture, image })),
                  Effect.catch((error) =>
                    Effect.logError("the selection glow; pins drawn without it", error).pipe(
                      Effect.as(undefined),
                    ),
                  ),
                );
          const art: PinArtSet = {
            symbols: new Map(file.symbols.map((symbol) => [symbol.id, symbol])),
            images: new Map(images),
            glow,
          };
          return art;
        }).pipe(Effect.tapCause((cause) => Effect.logError("the pin symbols", cause)));
      }),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE));

// A nested family's weakly held lookup can disappear while its art atoms are still live.
const pinArtFamily = Atom.family(([id, scale]: readonly [RegionId, number]) => pinArt(id, scale));

// Keyed by the files the device pixel ratio picks, so a zoom step that keeps them loads nothing.
export const pinArtAtom = (id: RegionId, ratio: number) => pinArtFamily([id, artScale(ratio)]);

// While a zoom step's new files load, the pins keep the old ones instead of turning into badges.
export function usePinArt(id: RegionId, ratio: number): PinArtSet | undefined {
  const current = successOf(useDataAtom(pinArtAtom(id, ratio)));
  const [kept, setKept] = useState<{ readonly id: RegionId; readonly art: PinArtSet }>();
  if (current !== undefined && current !== kept?.art) setKept({ id, art: current });
  return current ?? (kept?.id === id ? kept.art : undefined);
}
