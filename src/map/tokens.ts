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
