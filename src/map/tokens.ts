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
  // The canvas has no font-size-adjust, so sizes are multiplied by this (docs/ui.md section 7.3).
  readonly fontScale: number;
}

type GameColourToken = Exclude<
  keyof MapTokens,
  "font" | "fontScale" | "badgeFill" | "badgeText" | "badgeEdge" | "label" | "shadow"
>;

// Each pin token's game value (docs/ui.md section 2.2).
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

// A custom property's computed value is its text, so the colour is read from a probe's `color`.
function resolveColour(probe: HTMLElement, name: string): string {
  probe.style.color = `var(${name})`;
  return getComputedStyle(probe).color;
}

// docs/ui.md section 7.3: measured on a 1000 px "H".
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
      // The cluster badge has no original (docs/ui.md section 12).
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

// Canvases of one commit share one read. A later mount, or a theme change, reads again.
export function tokensOnceFontsReady(): Promise<MapTokens> {
  tokenRead ??= document.fonts.ready.then(() => {
    tokenRead = undefined;
    return readMapTokens(document.documentElement);
  });
  return tokenRead;
}

export function refreshWhenMapTokensReady(refresh: () => void): () => void {
  let cancelled = false;
  void document.fonts.ready.then(() => {
    if (!cancelled) refresh();
  });
  return () => {
    cancelled = true;
  };
}

// A model colour equal to a token's game value is painted as that token's current value.
// Anything else, and a missing token set, is painted as the file has it.
export function paintColour(colour: string, tokens: MapTokens | undefined): string {
  const token = TOKEN_OF_GAME_COLOUR.get(colour.toLowerCase());
  return token === undefined || tokens === undefined ? colour : tokens[token];
}
