import { Effect } from "effect";
import { createContext, use, useEffect, useSyncExternalStore, type ReactNode } from "react";
import {
  atlasRuntime,
  entryAtom,
  successOf,
  uiElementsAtom,
  useDataAtom,
} from "../data/atlas-data.ts";
import type { ArtFiles, UiElementsFile, UiSymbolArt } from "../data/schema.ts";
import { cn } from "../lib/utils.ts";
import type { UiSymbolName } from "./ui-element-names.ts";

/**
 * The file of `files` for the device pixel ratio: the files of ratios 1, 2 and 3 draw no line
 * thinner than one device pixel at their ratio, so a ratio between two takes the lower one's
 * (docs/ui.md section 4.1).
 */
export const artFile = (files: ArtFiles, pixelRatio: number): string =>
  files[Math.min(Math.max(Math.floor(pixelRatio), 1), files.length) - 1] ?? files[0];

const kebab = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

/** The custom property of the frame `name`: `frameSelectMap` is `--w3-frame-select-map`. */
export const frameProperty = (name: string): string =>
  `--w3-frame${kebab(name.replace(/^frame/, ""))}`;

/**
 * Sets on `root.style` each frame's file for the device pixel ratio and its slice, and each
 * bitmap's file, as `base` + its path. A frame's file is nine-sliced to whole pixels, so CSS
 * border-image's nine-slice with the same slice continues it exactly (docs/ui.md section 4.3).
 */
export function installGameUi(
  file: UiElementsFile,
  root: HTMLElement,
  pixelRatio: number,
  base: string,
): void {
  for (const frame of file.frames) {
    const property = frameProperty(frame.name);
    root.style.setProperty(property, `url("${base}${artFile(frame.files, pixelRatio)}")`);
    root.style.setProperty(`${property}-slice`, String(frame.slice));
  }
  for (const { name, file: path } of file.bitmaps) {
    root.style.setProperty(`--w3-bitmap-${kebab(name)}`, `url("${base}${path}")`);
  }
}

/** The symbols by name and the device pixel ratio their files are picked for. */
export interface GameSymbols {
  readonly symbols: ReadonlyMap<string, UiSymbolArt>;
  readonly pixelRatio: number;
}

/** The interface elements' symbols; `undefined` while they load or after a failure. */
export const GameUiContext = createContext<GameSymbols | undefined>(undefined);

/**
 * A symbol of the game's interface: its file for the device pixel ratio at its own size times
 * `scale`; nothing while the index loads or when it lacks the symbol.
 */
export function GameSymbol(props: {
  readonly name: UiSymbolName;
  readonly scale?: number;
  readonly className?: string;
}): ReactNode {
  const ui = use(GameUiContext);
  const symbol = ui?.symbols.get(props.name);
  if (ui === undefined || symbol === undefined) return null;
  const scale = props.scale ?? 1;
  const file = artFile(symbol.files, ui.pixelRatio);
  // Chromium rasterizes an SVG image differently where a raster tile's seam crosses it, which put
  // two arrows outside their thresholds; on a layer of its own the image is drawn whole (measured:
  // mapLegendArrowDown at ratio 1 went from 2.63% to 0% differing pixels). Bitmaps are unaffected.
  return (
    <img
      alt=""
      aria-hidden="true"
      src={`${import.meta.env.BASE_URL}${file}`}
      width={symbol.width * scale}
      height={symbol.height * scale}
      className={cn(
        "block max-w-none",
        file.endsWith(".svg") && "will-change-transform",
        props.className,
      )}
    />
  );
}

// The index of the interface elements. A failure of the entry is shown by the page that reads it,
// so only a failure of the index is logged.
const gameUiAtom = atlasRuntime.atom((get) =>
  Effect.gen(function* () {
    yield* get.result(entryAtom);
    return yield* get
      .result(uiElementsAtom)
      .pipe(Effect.tapCause((cause) => Effect.logError("the interface elements", cause)));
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

/** Loads the index of the game's interface elements, installs the frames and bitmaps on the page, and gives the symbols to `GameSymbol`. */
export function GameUiProvider(props: { readonly children: ReactNode }): ReactNode {
  const file = successOf(useDataAtom(gameUiAtom));
  const ratio = usePixelRatio();
  useEffect(() => {
    if (file !== undefined) {
      installGameUi(file, document.documentElement, ratio, import.meta.env.BASE_URL);
    }
  }, [file, ratio]);
  return (
    <GameUiContext
      value={
        file === undefined
          ? undefined
          : {
              symbols: new Map(file.symbols.map((symbol) => [symbol.name, symbol])),
              pixelRatio: ratio,
            }
      }
    >
      {props.children}
    </GameUiContext>
  );
}
