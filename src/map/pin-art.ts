// The pin symbols and the selection glow, with every PNG they name decoded, ready for the
// synchronous drawing of `pin-symbols.ts`. Imported only from the region page's side and the
// components page, never from the entry chunk.
import { Effect } from "effect";
import { Atom } from "effect/reactivity";
import {
  atlasRuntime,
  entryAtom,
  MANIFEST_IDLE,
  pinSymbolsAtom,
  uiElementsAtom,
} from "../data/atlas-data.ts";
import { imageHrefs } from "../ui/gameUi.tsx";
import type { PinArt } from "./pin-symbols.ts";

const GLOW_NAME = "pinGlow";

const decodeImage = async (url: string): Promise<ImageBitmap> => {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return createImageBitmap(await response.blob());
};

/**
 * The pin art once the symbols file, the interface elements and every PNG they name are loaded;
 * `undefined` when the entry names no symbols file. A failure of the entry is shown by the page
 * that reads it, so only a failure of these files or a PNG is logged. A failed interface elements
 * file leaves only the glow out (`glow: undefined`).
 */
export const pinArtAtom = atlasRuntime
  .atom((get) =>
    Effect.gen(function* () {
      yield* get.result(entryAtom);
      return yield* Effect.gen(function* () {
        const file = yield* get.result(pinSymbolsAtom);
        if (file === undefined) return undefined;
        // Only the selection glow needs the interface elements: without them the pins keep their symbols.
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
        const glow = ui?.symbols.find((symbol) => symbol.name === GLOW_NAME);
        const hrefs = new Set(
          [...file.symbols, ...(glow === undefined ? [] : [glow])].flatMap((symbol) =>
            imageHrefs(symbol.layers),
          ),
        );
        const images = yield* Effect.forEach(
          hrefs,
          (href) =>
            Effect.tryPromise(() => decodeImage(`${import.meta.env.BASE_URL}${href}`)).pipe(
              Effect.map((image) => [href, image] as const),
            ),
          { concurrency: "unbounded" },
        );
        const art: PinArt = {
          symbols: new Map(file.symbols.map((symbol) => [symbol.id, symbol])),
          images: new Map(images),
          glow,
        };
        return art;
      }).pipe(Effect.tapCause((cause) => Effect.logError("the pin symbols", cause)));
    }),
  )
  .pipe(Atom.setIdleTTL(MANIFEST_IDLE));
