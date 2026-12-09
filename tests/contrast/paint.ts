// Reads colours as getComputedStyle reports them, composites the layers that paint under a pixel,
// and computes the WCAG 2.2 contrast ratio.

/** sRGB channels from 0 to 1, not premultiplied, with alpha. */
export type Colour = {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
};

const numbers = (text: string): Array<number> =>
  text
    .split(/[\s,/]+/)
    .filter((part) => part !== "")
    .map((part) => (part.endsWith("%") ? Number(part.slice(0, -1)) / 100 : Number(part)));

const toGamma = (linear: number): number => {
  const clamped = Math.min(1, Math.max(0, linear));
  return clamped <= 0.0031308 ? 12.92 * clamped : 1.055 * clamped ** (1 / 2.4) - 0.055;
};

// Björn Ottosson's OKLab to linear sRGB matrices.
const fromOklab = (l: number, a: number, b: number): [number, number, number] => {
  const lc = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const mc = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const sc = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    toGamma(4.0767416621 * lc - 3.3077115913 * mc + 0.2309699292 * sc),
    toGamma(-1.2684380046 * lc + 2.6097574011 * mc - 0.3413193965 * sc),
    toGamma(-0.0041960863 * lc - 0.7034186147 * mc + 1.707614701 * sc),
  ];
};

/** A computed colour: `rgb()`, `rgba()`, `color(srgb …)` or `oklab()`, the forms Chromium reports. */
export const parse = (css: string): Colour => {
  const match = /^(rgba?|color|oklab)\((.*)\)$/.exec(css.trim());
  if (match === null) throw new Error(`Unread colour ${css}`);
  const [, kind, body = ""] = match;
  if (kind === "color") {
    if (!body.startsWith("srgb ")) throw new Error(`Unread colour space ${css}`);
    const [r = 0, g = 0, b = 0, a = 1] = numbers(body.slice(5));
    return { r, g, b, a };
  }
  if (kind === "oklab") {
    const [l = 0, ca = 0, cb = 0, a = 1] = numbers(body);
    const [r, g, b] = fromOklab(l, ca, cb);
    return { r, g, b, a };
  }
  const [r = 0, g = 0, b = 0, a = 1] = numbers(body);
  return { r: r / 255, g: g / 255, b: b / 255, a };
};

export const hex = (value: string): Colour => {
  const channel = (at: number) => Number.parseInt(value.slice(at, at + 2), 16) / 255;
  return { r: channel(1), g: channel(3), b: channel(5), a: 1 };
};

export const toHex = ({ r, g, b }: Colour): string =>
  `#${[r, g, b]
    .map((channel) =>
      Math.round(channel * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;

const TRANSPARENT: Colour = { r: 0, g: 0, b: 0, a: 0 };

// Source over, in the gamma-encoded space browsers blend in.
const over = (top: Colour, bottom: Colour): Colour => {
  const a = top.a + bottom.a * (1 - top.a);
  if (a === 0) return TRANSPARENT;
  const mix = (t: number, b: number) => (t * top.a + b * bottom.a * (1 - top.a)) / a;
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a };
};
const fade = (colour: Colour, opacity: number): Colour => ({ ...colour, a: colour.a * opacity });

/** One element's own fill and its opacity, which also fades everything painted inside it. */
export type Layer = { readonly fill: Colour; readonly opacity: number };

export const layerOf = (element: Element): Layer => {
  const style = getComputedStyle(element);
  return { fill: parse(style.backgroundColor), opacity: Number(style.opacity) };
};

/**
 * The layers from `element` out to the page, innermost first, stopping before `body`, whose place
 * the map or a base colour takes. `skipOwnFill` leaves the element's fill out (an outline lies
 * outside it); `skipOwnOpacity` measures the element as if it were shown.
 */
export const layersOf = (
  element: Element,
  options: { readonly skipOwnFill?: boolean; readonly skipOwnOpacity?: boolean } = {},
): Array<Layer> => {
  const layers: Array<Layer> = [];
  for (
    let current: Element | null = element;
    current !== null && current !== document.body;
    current = current.parentElement
  ) {
    const layer = layerOf(current);
    if (current !== element) layers.push(layer);
    else
      layers.push({
        fill: options.skipOwnFill === true ? TRANSPARENT : layer.fill,
        opacity: options.skipOwnOpacity === true ? 1 : layer.opacity,
      });
  }
  return layers;
};

/**
 * The colour a pixel ends up with: `top` (text, a border, or nothing) inside the innermost layer,
 * each layer's opacity applied to its group, then the layers `below` (outermost last), then `base`.
 */
export const composite = (
  layers: ReadonlyArray<Layer>,
  top: Colour,
  base: Colour,
  below: ReadonlyArray<Layer> = [],
): Colour => {
  let group = top;
  for (const layer of [...layers, ...below]) group = fade(over(group, layer.fill), layer.opacity);
  return over(group, base);
};

const linear = (channel: number): number =>
  channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;

export const luminance = ({ r, g, b }: Colour): number =>
  0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

export const ratio = (one: Colour, other: Colour): number => {
  const [light, dark] = [luminance(one), luminance(other)].sort((x, y) => y - x);
  return ((light ?? 0) + 0.05) / ((dark ?? 0) + 0.05);
};

/** WCAG 2.2: 3:1 for large text (24 px, or bold from 18.66 px), 4.5:1 otherwise. */
export const textRequirement = (element: Element): number => {
  const style = getComputedStyle(element);
  const size = Number.parseFloat(style.fontSize);
  return size >= 24 || (Number(style.fontWeight) >= 700 && size >= 18.66) ? 3 : 4.5;
};

/** The element whose own text node holds `text`: the one the text is painted by. */
export const textElement = (root: Element, text: string): Element => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    if (node.textContent?.trim() === text && node.parentElement !== null) return node.parentElement;
  }
  throw new Error(`No element paints "${text}"`);
};

/** Waits for the element's colour transitions, so that the end colours are read. */
export const transitionsDone = async (element: Element): Promise<void> => {
  await Promise.all(
    element
      .getAnimations()
      .filter((animation) => animation instanceof CSSTransition)
      .map((animation) => animation.finished),
  );
};
