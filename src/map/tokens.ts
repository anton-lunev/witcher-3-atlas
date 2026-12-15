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
      outline: resolveColour(probe, "--w3-pin-outline"),
      accent: resolveColour(probe, "--w3-accent"),
      quest: resolveColour(probe, "--w3-quest"),
      label: resolveColour(probe, "--w3-pin-label"),
      shadow: resolveColour(probe, "--w3-pin-shadow"),
      // The cluster badge has no original (docs/ui.md section 12).
      badgeFill: resolveColour(probe, "--w3-row"),
      badgeText: resolveColour(probe, "--w3-text-title"),
      badgeEdge: resolveColour(probe, "--w3-frame"),
      font,
      fontScale: capScale(font, Number.parseFloat(style.getPropertyValue("--w3-cap"))),
      labelScale: scaleOf(style, "--w3-map-label-scale"),
    };
  } finally {
    probe.remove();
  }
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
