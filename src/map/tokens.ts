/** Colours and the font the canvas needs, read from the same CSS custom properties the DOM uses (docs/ui.md section 7.3). */
export interface MapTokens {
  readonly glyph: string;
  readonly outline: string;
  readonly detail: string;
  readonly ground: string;
  readonly travel: string;
  readonly accent: string;
  readonly quest: string;
  readonly hos: string;
  readonly baw: string;
  readonly disabled: string;
  readonly label: string;
  readonly shadow: string;
  readonly badgeFill: string;
  readonly badgeText: string;
  readonly badgeEdge: string;
  readonly font: string;
  /**
   * The canvas has no `font-size-adjust`, so it multiplies each size by this: the DOM's
   * `cap-height` (--w3-cap) over the face's own cap height per em, which sets the canvas's capitals
   * as tall as the DOM's (docs/ui.md section 3.3).
   */
  readonly fontScale: number;
}

type GameColourToken = Exclude<
  keyof MapTokens,
  "font" | "fontScale" | "badgeFill" | "badgeText" | "badgeEdge" | "label" | "shadow"
>;

/** Each pin token's game value (docs/ui.md section 2.2). */
const GAME_COLOURS: Readonly<Record<GameColourToken, string>> = {
  glyph: "#ffffff",
  outline: "#373535",
  detail: "#343433",
  ground: "#1d1d1b",
  travel: "#89d889",
  accent: "#ff9900",
  quest: "#ffcc00",
  hos: "#55aae3",
  baw: "#fb712f",
  disabled: "#999999",
};

const TOKEN_OF_GAME_COLOUR: ReadonlyMap<string, GameColourToken> = new Map(
  Object.entries(GAME_COLOURS).flatMap(([token, colour]) =>
    isGameColourToken(token) ? [[colour, token] as const] : [],
  ),
);

function isGameColourToken(token: string): token is GameColourToken {
  return Object.hasOwn(GAME_COLOURS, token);
}

/** A custom property's computed value is its text, so a colour is resolved through a probe's `color`. */
function resolveColour(probe: HTMLElement, name: string): string {
  probe.style.color = `var(${name})`;
  return getComputedStyle(probe).color;
}

/** The cap height `font` asks for over the cap height `family` draws, measured on a 1000 px "H". */
function capScale(family: string, cap: number): number {
  const context = new OffscreenCanvas(1, 1).getContext("2d");
  if (context === null) return 1;
  context.font = `1000px ${family}`;
  const drawn = context.measureText("H").actualBoundingBoxAscent;
  return Number.isFinite(cap) && drawn > 0 ? (cap * 1000) / drawn : 1;
}

export function readMapTokens(root: HTMLElement): MapTokens {
  const probe = document.createElement("span");
  probe.style.display = "none";
  root.append(probe);
  const style = getComputedStyle(root);
  const font = style.getPropertyValue("--font-w3").trim();
  try {
    return {
      glyph: resolveColour(probe, "--w3-pin-glyph"),
      outline: resolveColour(probe, "--w3-pin-outline"),
      detail: resolveColour(probe, "--w3-pin-detail"),
      ground: resolveColour(probe, "--w3-pin-ground"),
      travel: resolveColour(probe, "--w3-pin-travel"),
      accent: resolveColour(probe, "--w3-accent"),
      quest: resolveColour(probe, "--w3-quest"),
      hos: resolveColour(probe, "--w3-hos"),
      baw: resolveColour(probe, "--w3-baw"),
      disabled: resolveColour(probe, "--w3-pin-disabled"),
      label: resolveColour(probe, "--w3-pin-label"),
      shadow: resolveColour(probe, "--w3-pin-shadow"),
      // The cluster badge has no original: the legend row's band, its counter's colour and the panel frame's line.
      badgeFill: resolveColour(probe, "--w3-row"),
      badgeText: resolveColour(probe, "--w3-text-title"),
      badgeEdge: resolveColour(probe, "--w3-frame"),
      font,
      fontScale: capScale(font, Number.parseFloat(style.getPropertyValue("--w3-cap"))),
    };
  } finally {
    probe.remove();
  }
}

let tokenRead: Promise<MapTokens> | undefined;

/**
 * The page's tokens once its fonts are ready, read once for every canvas that asks before they
 * are: the canvases of one commit share one read, and a later mount or a theme change reads again.
 */
export function tokensOnceFontsReady(): Promise<MapTokens> {
  tokenRead ??= document.fonts.ready.then(() => {
    tokenRead = undefined;
    return readMapTokens(document.documentElement);
  });
  return tokenRead;
}

/** Refreshes a map layer's token cache once the atlas fonts and styles are ready. */
export function refreshWhenMapTokensReady(refresh: () => void): () => void {
  let cancelled = false;
  void document.fonts.ready.then(() => {
    if (!cancelled) refresh();
  });
  return () => {
    cancelled = true;
  };
}

/**
 * The colour to paint for a model colour: the token's current value when `colour` is that token's
 * game value, `colour` itself otherwise or without tokens. The default theme so draws every colour as
 * the file has it.
 */
export function paintColour(colour: string, tokens: MapTokens | undefined): string {
  const token = TOKEN_OF_GAME_COLOUR.get(colour.toLowerCase());
  return token === undefined || tokens === undefined ? colour : tokens[token];
}
