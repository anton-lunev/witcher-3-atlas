import { Effect } from "effect";
import { memoize } from "effect/Function";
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

// A ratio between two takes the lower file, whose lines are still one device pixel (docs/ui.md section 4.1).
export const artScale = (pixelRatio: number): number =>
  Math.min(Math.max(Math.floor(pixelRatio), 1), 3);

export const artFile = (files: ArtFiles, pixelRatio: number): string =>
  files[artScale(pixelRatio) - 1] ?? files[0];

const kebab = (name: string): string =>
  name.replaceAll(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

export const frameProperty = (name: string): string =>
  `--w3-frame${kebab(name.replace(/^frame/, ""))}`;

// A frame's file is nine-sliced to whole pixels, so border-image with the same slice continues it
// exactly (docs/ui.md section 4.1).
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
  for (const symbol of file.symbols) {
    root.style.setProperty(
      `--w3-symbol-${kebab(symbol.name)}`,
      `url("${base}${artFile(symbol.files, pixelRatio)}")`,
    );
  }
}

export interface GameSymbols {
  readonly symbols: ReadonlyMap<string, UiSymbolArt>;
  readonly pixelRatio: number;
}

export const GameUiContext = createContext<GameSymbols | undefined>(undefined);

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
  // Chromium rasterizes an SVG image differently across a raster tile's seam; its own layer draws it
  // whole (docs/ui.md section 4.3).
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

// The page that reads the entry shows its failure, so only the index's failure is logged.
const gameUiAtom = atlasRuntime.atom((get) =>
  Effect.gen(function* () {
    yield* get.result(entryAtom);
    return yield* get
      .result(uiElementsAtom)
      .pipe(Effect.tapCause((cause) => Effect.logError("the interface elements", cause)));
  }),
);

// One resolution media query shared by every caller, renewed whenever the ratio changes.
const pixelRatioListeners = new Set<() => void>();
let pixelRatioQuery: MediaQueryList | undefined;
const onPixelRatioChange = (): void => {
  attachPixelRatioQuery();
  for (const listener of pixelRatioListeners) listener();
};
function attachPixelRatioQuery(): void {
  pixelRatioQuery?.removeEventListener("change", onPixelRatioChange);
  pixelRatioQuery = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  pixelRatioQuery.addEventListener("change", onPixelRatioChange);
}
function subscribePixelRatio(onChange: () => void): () => void {
  if (pixelRatioListeners.size === 0) attachPixelRatioQuery();
  pixelRatioListeners.add(onChange);
  return () => {
    pixelRatioListeners.delete(onChange);
    if (pixelRatioListeners.size === 0) {
      pixelRatioQuery?.removeEventListener("change", onPixelRatioChange);
      pixelRatioQuery = undefined;
    }
  };
}

const pixelRatio = (): number => window.devicePixelRatio;

// The prerender has no screen; hydration starts at 1 and the real ratio follows.
const serverPixelRatio = (): number => 1;

export const usePixelRatio = (): number =>
  useSyncExternalStore(subscribePixelRatio, pixelRatio, serverPixelRatio);

const symbolsByFile = memoize(
  (file: UiElementsFile): ReadonlyMap<string, UiSymbolArt> =>
    new Map(file.symbols.map((symbol) => [symbol.name, symbol])),
);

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
              symbols: symbolsByFile(file),
              pixelRatio: ratio,
            }
      }
    >
      {props.children}
    </GameUiContext>
  );
}
