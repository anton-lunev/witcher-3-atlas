// Decoded up front because OpenLayers styles are synchronous. Kept out of the entry chunk.
import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import {
  atlasRuntime,
  entryAtom,
  MANIFEST_IDLE,
  pinSymbolsAtom,
  uiElementsAtom,
} from "../data/atlas-data.ts";
import type { PinArt, PinPicture } from "../data/schema.ts";
import { artFile } from "../ui/gameUi.tsx";

export interface PinArtSet {
  readonly symbols: ReadonlyMap<string, PinArt>;
  readonly images: ReadonlyMap<string, HTMLImageElement>;
  readonly glow: { readonly picture: PinPicture; readonly image: HTMLImageElement } | undefined;
}

const decodedImage = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

// The page that reads the entry shows its failure, so only these files' failures are logged.
export const pinArtAtom = atlasRuntime
  .atom((get) =>
    Effect.gen(function* () {
      yield* get.result(entryAtom);
      return yield* Effect.gen(function* () {
        const file = yield* get.result(pinSymbolsAtom);
        if (file === undefined) return undefined;
        // Only the selection glow needs the interface elements: without them the pins keep their pictures.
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
        const ratio = window.devicePixelRatio;
        const load = (picture: PinPicture) =>
          Effect.tryPromise(() =>
            decodedImage(`${import.meta.env.BASE_URL}${artFile(picture.files, ratio)}`),
          );
        const images = yield* Effect.forEach(
          file.symbols,
          (symbol) => load(symbol.map).pipe(Effect.map((image) => [symbol.id, image] as const)),
          { concurrency: "unbounded" },
        );
        const glow =
          ui?.glow === undefined ? undefined : { picture: ui.glow, image: yield* load(ui.glow) };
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
