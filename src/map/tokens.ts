export interface MapTokens {
  readonly outline: string;
  readonly accent: string;
  readonly quest: string;
  readonly label: string;
  readonly shadow: string;
  readonly badgeFill: string;
  readonly badgeText: string;
  readonly badgeEdge: string;
  readonly font: string;
  // The canvas has no font-size-adjust, so sizes are multiplied by this (docs/ui.md section 7.3).
  readonly fontScale: number;
  // Below 64 rem place names draw smaller (docs/ui.md section 7.6).
  readonly labelScale: number;
}

const scaleOf = (style: CSSStyleDeclaration, name: string): number => {
  const value = Number.parseFloat(style.getPropertyValue(name));
  return Number.isFinite(value) && value > 0 ? value : 1;
};

let measure: OffscreenCanvasRenderingContext2D | null | undefined;

// docs/ui.md section 7.3: measured on a 1000 px "H".
function capScale(family: string, cap: number): number {
  if (measure === undefined) measure = new OffscreenCanvas(1, 1).getContext("2d");
  if (measure === null) return 1;
  measure.font = `1000px ${family}`;
  const drawn = measure.measureText("H").actualBoundingBoxAscent;
  return Number.isFinite(cap) && drawn > 0 ? (cap * 1000) / drawn : 1;
}

export function readMapTokens(root: HTMLElement): MapTokens {
  const style = getComputedStyle(root);
  const font = style.getPropertyValue("--font-w3").trim();
  // Canvas and OpenLayers accept the CSS hex and rgb() values directly, avoiding a layout per colour.
  const colour = (name: string) => style.getPropertyValue(name).trim() || style.color;
  return {
    outline: colour("--w3-pin-outline"),
    accent: colour("--w3-accent"),
    quest: colour("--w3-quest"),
    label: colour("--w3-pin-label"),
    shadow: colour("--w3-pin-shadow"),
    // The cluster badge has no original (docs/ui.md section 12).
    badgeFill: colour("--w3-row"),
    badgeText: colour("--w3-text-title"),
    badgeEdge: colour("--w3-frame"),
    font,
    fontScale: capScale(font, Number.parseFloat(style.getPropertyValue("--w3-cap"))),
    labelScale: scaleOf(style, "--w3-map-label-scale"),
  };
}

export function refreshWhenMapTokensReady(refresh: () => void): () => void {
  let cancelled = false;
  void document.fonts.ready.then(() => {
    if (cancelled) return;
    refresh();
    // A later language or font subset can replace a fallback already cached on canvas.
    document.fonts.addEventListener("loadingdone", refresh);
  });
  return () => {
    cancelled = true;
    document.fonts.removeEventListener("loadingdone", refresh);
  };
}
