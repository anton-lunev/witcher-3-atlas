// The pin pictures the map draws, each map picture's file for the device pixel ratio decoded, ready
// for the synchronous styles of `symbols.ts`. Imported only from the region page's side, never from
// the entry chunk.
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
  /** Each pin type's entry of the pin art index. */
  readonly symbols: ReadonlyMap<string, PinArt>;
  /** Each pin type's map picture, decoded, for the map's pixel ratio. */
  readonly images: ReadonlyMap<string, HTMLImageElement>;
  /** The selection glow's picture, decoded; undefined when the interface elements are missing. */
  readonly glow: { readonly picture: PinPicture; readonly image: HTMLImageElement } | undefined;
}

/** The image of `url`, once decoded. */
const decodedImage = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

/**
 * The pin art once the index, the interface elements and every map picture are loaded, for the
 * device pixel ratio the map is made at (docs/ui.md section 7.3); `undefined` when the entry names
 * no pin art. A failure of the entry is shown by the page that reads it, so only a failure of
 * these files is logged. A failed interface elements file leaves only the glow out.
 */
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
