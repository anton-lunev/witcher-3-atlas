// docs/ui.md sections 7 and 12. Pins are the extractor's pictures; only the atlas's own badge, count
// box and label are drawn on a canvas, the one place outside OpenLayers that uses one.
import type Icon from "ol/style/Icon";
import Style, { type DeclutterMode } from "ol/style/Style";
import type { PinPicture } from "../data/schema.ts";
import type { LevelBadge } from "../interiors/plans.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type { MapArt } from "./pin-art.ts";
import {
  COUNT_BOX_OFFSET,
  countBoxAbove,
  disabledPinType,
  FOUND_OPACITY,
  GLOW_ROOM,
  LEVEL_ARROW_GAP,
  LEVEL_ARROW_HEIGHT,
  LEVEL_ARROW_WIDTH,
  LEVEL_BOX_HEIGHT,
  LEVEL_BOX_INSET,
  LEVEL_TEXT,
  levelArrowPoints,
  MAP_SCALE,
  TWIPS_PER_PIXEL,
} from "./pin-symbols.ts";
import { SameOriginIcon } from "./same-origin-icon.ts";
import type { MapTokens } from "./tokens.ts";

interface Sprite {
  readonly canvas: HTMLCanvasElement;
  readonly anchor: readonly [number, number];
}

const context2d = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("a canvas without a 2d context");
  return context;
};

const canvasOf = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

// docs/ui.md section 12.
const BADGE_DIAMETER = 30;
const BADGE_TEXT = 20;
const BADGE_LINE = 0.9;
// docs/ui.md section 7.2.
const LABEL_SIZE = 23;
const LABEL_CENTRE = -2;
const LABEL_BASELINE = 34.68;

// docs/ui.md section 12.
const COUNT_BOX_HEIGHT = 24;
const COUNT_BOX_INSET = 4;
// docs/ui.md section 4.5: a canvas shadow's blur is 2σ of the game's three box blurs.
const LABEL_SHADOW_BLUR = 2 * Math.sqrt((3 * (2 ** 2 - 1)) / 12);
const LABEL_SHADOW_DISTANCE = 1;
// The shadow's room round a label's text, in CSS px.
export const LABEL_ROOM = 4;
const SELECTED_Z = 1;
// docs/ui.md section 7.2: a hovered pin shows the selection glow at this strength.
export const HOVER_GLOW_OPACITY = 0.5;

const fontOf = (size: number, tokens: MapTokens): string =>
  `400 ${size * tokens.fontScale}px ${tokens.font}`;

let measuring: CanvasRenderingContext2D | undefined;

const measureText = (text: string, font: string): TextMetrics => {
  measuring ??= context2d(canvasOf(1, 1));
  measuring.font = font;
  return measuring.measureText(text);
};

// Flash draws a line thinner than one device pixel one device pixel wide.
const badgeLine = (pixelRatio: number): number => Math.max(1, BADGE_LINE * pixelRatio);

function drawCount(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tokens: MapTokens,
  pixelRatio: number,
  size = BADGE_TEXT,
): void {
  context.font = fontOf(size * pixelRatio, tokens);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = tokens.badgeText;
  context.fillText(text, x, y + 0.5 * pixelRatio);
}

function badgeSprite(text: string, tokens: MapTokens, pixelRatio: number): Sprite {
  const radius = (BADGE_DIAMETER / 2) * pixelRatio;
  const line = badgeLine(pixelRatio);
  const size = Math.ceil(2 * radius + 2 * line);
  const canvas = canvasOf(size, size);
  const context = context2d(canvas);
  const centre = size / 2;
  context.beginPath();
  context.arc(centre, centre, radius, 0, 2 * Math.PI);
  context.fillStyle = tokens.badgeFill;
  context.fill();
  context.lineWidth = line;
  context.strokeStyle = tokens.badgeEdge;
  context.stroke();
  drawCount(context, text, centre, centre, tokens, pixelRatio);
  return { canvas, anchor: [centre, centre] };
}

function countSprite(above: number, text: string, tokens: MapTokens, pixelRatio: number): Sprite {
  const line = badgeLine(pixelRatio);
  const boxWidth = Math.ceil(
    measureText(text, fontOf(BADGE_TEXT * pixelRatio, tokens)).width +
      2 * COUNT_BOX_INSET * pixelRatio,
  );
  const boxHeight = Math.ceil(COUNT_BOX_HEIGHT * pixelRatio);
  const canvas = canvasOf(boxWidth, boxHeight);
  const context = context2d(canvas);
  context.fillStyle = tokens.badgeFill;
  context.fillRect(0, 0, boxWidth, boxHeight);
  context.lineWidth = line;
  context.strokeStyle = tokens.badgeEdge;
  context.strokeRect(line / 2, line / 2, boxWidth - line, boxHeight - line);
  drawCount(context, text, boxWidth / 2, boxHeight / 2, tokens, pixelRatio);
  return {
    canvas,
    anchor: [-Math.round(COUNT_BOX_OFFSET * pixelRatio), Math.round(above + boxHeight / 2)],
  };
}

// Pointing down or up, centred on (x, y), in device px.
function drawArrow(
  context: CanvasRenderingContext2D,
  down: boolean,
  x: number,
  y: number,
  pixelRatio: number,
): void {
  const left = x - (LEVEL_ARROW_WIDTH / 2) * pixelRatio;
  const top = y - (LEVEL_ARROW_HEIGHT / 2) * pixelRatio;
  context.beginPath();
  for (const [pointX, pointY] of levelArrowPoints(down)) {
    context.lineTo(left + pointX * pixelRatio, top + pointY * pixelRatio);
  }
  context.closePath();
  context.fill();
}

// `below` is device px from the anchor down to the box's centre.
function levelSprite(
  below: number,
  text: string,
  direction: LevelBadge["direction"],
  tokens: MapTokens,
  pixelRatio: number,
): Sprite {
  const line = badgeLine(pixelRatio);
  const arrow = (LEVEL_ARROW_WIDTH + LEVEL_ARROW_GAP) * pixelRatio;
  const textWidth = measureText(text, fontOf(LEVEL_TEXT * pixelRatio, tokens)).width;
  const boxWidth = Math.ceil(
    Math.max(arrow + textWidth + 2 * LEVEL_BOX_INSET * pixelRatio, LEVEL_BOX_HEIGHT * pixelRatio),
  );
  const boxHeight = Math.ceil(LEVEL_BOX_HEIGHT * pixelRatio);
  const canvas = canvasOf(boxWidth, boxHeight);
  const context = context2d(canvas);
  context.fillStyle = tokens.badgeFill;
  context.fillRect(0, 0, boxWidth, boxHeight);
  context.lineWidth = line;
  context.strokeStyle = tokens.accent;
  context.strokeRect(line / 2, line / 2, boxWidth - line, boxHeight - line);
  const start = (boxWidth - arrow - textWidth) / 2;
  context.fillStyle = tokens.accent;
  drawArrow(
    context,
    direction === "down",
    start + (LEVEL_ARROW_WIDTH / 2) * pixelRatio,
    boxHeight / 2,
    pixelRatio,
  );
  drawCount(
    context,
    text,
    start + arrow + textWidth / 2,
    boxHeight / 2,
    tokens,
    pixelRatio,
    LEVEL_TEXT,
  );
  return {
    canvas,
    anchor: [-Math.round(COUNT_BOX_OFFSET * pixelRatio), Math.round(boxHeight / 2 - below)],
  };
}

// docs/ui.md section 7.2: the found tick, lucide's check as on the found check boxes, in the level
// box's frame, its right edge as far left of the pin's centre as the level box's left edge is right.
const TICK_SIZE = 12;
const TICK_STROKE = 4 / 24;
const TICK_PATH: ReadonlyArray<readonly [number, number]> = [
  [20, 6],
  [9, 17],
  [4, 12],
];

function tickSprite(below: number, tokens: MapTokens, pixelRatio: number): Sprite {
  const line = badgeLine(pixelRatio);
  const box = Math.ceil(LEVEL_BOX_HEIGHT * pixelRatio);
  const canvas = canvasOf(box, box);
  const context = context2d(canvas);
  context.fillStyle = tokens.badgeFill;
  context.fillRect(0, 0, box, box);
  context.lineWidth = line;
  context.strokeStyle = tokens.accent;
  context.strokeRect(line / 2, line / 2, box - line, box - line);
  const scale = (TICK_SIZE * pixelRatio) / 24;
  const inset = (box - TICK_SIZE * pixelRatio) / 2;
  context.lineWidth = 24 * TICK_STROKE * scale;
  context.lineCap = "round";
  context.lineJoin = "round";
  context.beginPath();
  for (const [x, y] of TICK_PATH) context.lineTo(inset + x * scale, inset + y * scale);
  context.stroke();
  return {
    canvas,
    anchor: [box + Math.round(COUNT_BOX_OFFSET * pixelRatio), Math.round(box / 2 - below)],
  };
}

// A quest start's type as a letter in a level-badge box, so the type does not rest on colour
// (docs/ui.md §12, Quest type mark). `right` and `down` place the box's top right corner from the
// pin's anchor, in CSS px.
export function typeMarkIcon(
  letter: string,
  tokens: MapTokens,
  pixelRatio: number,
  right: number,
  down: number,
): Icon {
  const line = badgeLine(pixelRatio);
  const size = Math.ceil(LEVEL_BOX_HEIGHT * pixelRatio);
  const textWidth = measureText(letter, fontOf(LEVEL_TEXT * pixelRatio, tokens)).width;
  const width = Math.ceil(Math.max(size, textWidth + 2 * LEVEL_BOX_INSET * pixelRatio));
  const canvas = canvasOf(width, size);
  const context = context2d(canvas);
  context.fillStyle = tokens.badgeFill;
  context.fillRect(0, 0, width, size);
  context.lineWidth = line;
  context.strokeStyle = tokens.accent;
  context.strokeRect(line / 2, line / 2, width - line, size - line);
  drawCount(context, letter, width / 2, size / 2, tokens, pixelRatio, LEVEL_TEXT);
  return iconOf(
    { canvas, anchor: [width - Math.round(right * pixelRatio), -Math.round(down * pixelRatio)] },
    pixelRatio,
    0,
    0,
    "none",
  );
}

function labelSprite(text: string, tokens: MapTokens, pixelRatio: number): Sprite {
  const font = fontOf(LABEL_SIZE * tokens.labelScale * pixelRatio, tokens);
  const metrics = measureText(text, font);
  const room = Math.ceil(LABEL_ROOM * pixelRatio);
  const ascent = metrics.fontBoundingBoxAscent;
  const canvas = canvasOf(
    Math.ceil(metrics.width) + 2 * room,
    Math.ceil(ascent + metrics.fontBoundingBoxDescent) + 2 * room,
  );
  const context = context2d(canvas);
  context.font = font;
  context.textBaseline = "alphabetic";
  context.fillStyle = tokens.label;
  context.shadowColor = tokens.shadow;
  context.shadowBlur = LABEL_SHADOW_BLUR * pixelRatio;
  context.shadowOffsetX = Math.SQRT1_2 * LABEL_SHADOW_DISTANCE * pixelRatio;
  context.shadowOffsetY = Math.SQRT1_2 * LABEL_SHADOW_DISTANCE * pixelRatio;
  // Strength 2: the shadow drawn twice.
  context.fillText(text, room, room + ascent);
  context.fillText(text, room, room + ascent);
  return { canvas, anchor: [canvas.width / 2, room + ascent] };
}

const iconOf = (
  sprite: Sprite,
  pixelRatio: number,
  right = 0,
  down = 0,
  declutterMode: DeclutterMode = "declutter",
): Icon =>
  new SameOriginIcon({
    img: sprite.canvas,
    size: [sprite.canvas.width, sprite.canvas.height],
    anchor: [sprite.anchor[0] - right * pixelRatio, sprite.anchor[1] - down * pixelRatio],
    anchorXUnits: "pixels",
    anchorYUnits: "pixels",
    scale: 1 / pixelRatio,
    declutterMode,
  });

// A quest marker's level badge, its box centred `below` CSS px under the marker's anchor.
export function levelBadgeIcon(
  level: LevelBadge,
  below: number,
  tokens: MapTokens,
  pixelRatio: number,
  language: string | undefined,
): Icon {
  const text = formatNumber(level.number, language);
  return iconOf(
    levelSprite(below * pixelRatio, text, level.direction, tokens, pixelRatio),
    pixelRatio,
  );
}

// An Icon sized in CSS px crops a raster of ratio 2 or 3, so it takes the natural size and scales
// down (docs/ui.md section 7.1).
export const pictureIcon = (
  image: HTMLImageElement | HTMLCanvasElement,
  picture: Pick<PinPicture, "width" | "anchor">,
  opacity = 1,
  declutterMode?: DeclutterMode,
): Icon => {
  const width = image instanceof HTMLCanvasElement ? image.width : image.naturalWidth;
  const height = image instanceof HTMLCanvasElement ? image.height : image.naturalHeight;
  const perCss = width / picture.width;
  return new SameOriginIcon({
    img: image,
    size: [width, height],
    anchor: [picture.anchor[0] * perCss, picture.anchor[1] * perCss],
    anchorXUnits: "pixels",
    anchorYUnits: "pixels",
    scale: 1 / perCss,
    opacity,
    declutterMode,
  });
};

// Chromium rasterises an SVG image again on every drawImage. Drawn once at the map's ratio, at its
// fractional size into whole canvas pixels, a pin is a 1:1 blit of the pixels the SVG would draw.
const rasters = new WeakMap<HTMLImageElement, Map<number, HTMLCanvasElement>>();

const isSvg = (image: HTMLImageElement): boolean =>
  /^data:image\/svg\+xml|\.svg(?:$|[?#])/.test(image.src);

export function pinRaster(
  image: HTMLImageElement,
  picture: Pick<PinPicture, "width" | "height">,
  pixelRatio: number,
): HTMLCanvasElement | undefined {
  if (!isSvg(image) || image.naturalWidth === 0) return undefined;
  let byRatio = rasters.get(image);
  if (byRatio === undefined) {
    byRatio = new Map();
    rasters.set(image, byRatio);
  }
  const known = byRatio.get(pixelRatio);
  if (known !== undefined) return known;
  const width = picture.width * pixelRatio;
  const height = picture.height * pixelRatio;
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(width);
  canvas.height = Math.ceil(height);
  const context = canvas.getContext("2d");
  if (context === null) return undefined;
  context.drawImage(image, 0, 0, width, height);
  byRatio.set(pixelRatio, canvas);
  return canvas;
}

// A map pin's picture as `pictureIcon` draws it, from a raster made for `pixelRatio`.
export const pinIcon = (
  image: HTMLImageElement | HTMLCanvasElement,
  picture: Pick<PinPicture, "width" | "height" | "anchor">,
  pixelRatio: number,
  opacity = 1,
): Icon => {
  const raster =
    image instanceof HTMLImageElement ? pinRaster(image, picture, pixelRatio) : undefined;
  if (raster === undefined) return pictureIcon(image, picture, opacity);
  return new SameOriginIcon({
    img: raster,
    size: [raster.width, raster.height],
    anchor: [picture.anchor[0] * pixelRatio, picture.anchor[1] * pixelRatio],
    anchorXUnits: "pixels",
    anchorYUnits: "pixels",
    scale: 1 / pixelRatio,
    opacity,
  });
};

// Left, top, right, bottom in CSS px round the anchor.
export type RestingBox = readonly [number, number, number, number];

// Where a place name sits against its pin's box (docs/ui.md section 7.6).
export type LabelSide = "below" | "right" | "left" | "above";

export const imageBox = (style: Style): RestingBox | undefined => {
  const image = style.getImage();
  const anchor = image?.getAnchor();
  const size = image?.getSize();
  if (image === null || image === undefined || !anchor || !size) return undefined;
  const [scaleX = 1, scaleY = 1] = image.getScaleArray();
  const [anchorX = 0, anchorY = 0] = anchor;
  const [width = 0, height = 0] = size;
  return [
    -anchorX * scaleX,
    -anchorY * scaleY,
    (width - anchorX) * scaleX,
    (height - anchorY) * scaleY,
  ];
};

// A pin picture's ink, without the room its picture keeps round it for the glow.
export const symbolInkBox = ([
  x = 0,
  y = 0,
  width = 0,
  height = 0,
]: ReadonlyArray<number>): RestingBox => {
  const perTwip = MAP_SCALE / TWIPS_PER_PIXEL;
  return [x * perTwip, y * perTwip, (x + width) * perTwip, (y + height) * perTwip];
};

// The language is part of every cache key because counts are formatted for it.
export class PinStyles {
  private readonly cache = new Map<string, Style | Array<Style>>();
  private readonly plainPins = new Map<string, Style | Array<Style>>();
  private readonly labels = new Map<string, Style>();
  private readonly labelSprites = new Map<string, Sprite>();
  private readonly boxes = new WeakMap<Style, RestingBox>();
  private readonly inks = new WeakMap<Style, RestingBox>();
  private extent: RestingBox = [0, 0, 0, 0];
  private art: MapArt | undefined;
  private tokens: MapTokens;
  private readonly pixelRatio: number;
  private readonly language: () => string | undefined;
  private lastLanguage: string | undefined;

  constructor(
    art: MapArt | undefined,
    tokens: MapTokens,
    pixelRatio: number,
    language: () => string | undefined,
  ) {
    this.art = art;
    this.tokens = tokens;
    this.pixelRatio = pixelRatio;
    this.language = language;
    this.lastLanguage = language();
  }

  setArt(art: MapArt | undefined): void {
    this.art = art;
    this.clear();
  }

  setTokens(tokens: MapTokens): void {
    this.tokens = tokens;
    this.clear();
  }

  // `level`: the floor of an indoor pin that is not the floor drawn at its spot.
  pin(
    pinType: string,
    selected: boolean,
    hovered = false,
    level?: LevelBadge,
    found = false,
  ): Style | Array<Style> {
    if (!selected && !hovered && level === undefined && !found) {
      this.syncLanguage();
      const known = this.plainPins.get(pinType);
      if (known !== undefined) return known;
      const symbol = this.symbolStyles(pinType, false, false, false);
      if (symbol !== undefined) {
        this.plainPins.set(pinType, symbol);
        return symbol;
      }
    }
    return this.cached(
      this.cache,
      `pin|${pinType}|${selected}|${hovered}|${level === undefined ? "" : `${level.direction}${level.number}`}|${found}`,
      () => {
        const styles =
          this.symbolStyles(pinType, selected, hovered, found) ??
          this.badgeStyles(this.badge(1), selected, hovered, found);
        const ticked = this.withTick(styles, pinType, selected || hovered, found);
        if (level === undefined) return ticked;
        const text = formatNumber(level.number, this.language());
        return [
          ...(Array.isArray(ticked) ? ticked : [ticked]),
          this.style(
            levelSprite(this.below(pinType), text, level.direction, this.tokens, this.pixelRatio),
            selected || hovered,
          ),
        ];
      },
    );
  }

  cluster(
    count: number,
    pinType: string | undefined,
    selected: boolean,
    hovered = false,
    found = false,
  ): Style | Array<Style> {
    return this.cached(
      this.cache,
      `cluster|${count}|${pinType ?? ""}|${selected}|${hovered}|${found}`,
      () => {
        const symbol = pinType === undefined ? undefined : this.art?.symbols.get(pinType);
        const base =
          pinType === undefined ? undefined : this.symbolStyles(pinType, selected, hovered, found);
        if (symbol === undefined || base === undefined) {
          const badge = this.badgeStyles(this.badge(count), selected, hovered, found);
          return this.withTick(badge, undefined, selected || hovered, found);
        }
        const above = countBoxAbove(symbol.viewBox[1], this.pixelRatio);
        const text = formatNumber(count, this.language());
        const ticked = this.withTick(base, pinType, selected || hovered, found);
        return [
          ...(Array.isArray(ticked) ? ticked : [ticked]),
          this.style(countSprite(above, text, this.tokens, this.pixelRatio), selected || hovered),
        ];
      },
    );
  }

  label(text: string, selected: boolean, minimumTop?: number): Style {
    this.syncLanguage();
    const key = `${text}|${selected}|${minimumTop ?? ""}`;
    const known = this.labels.get(key);
    if (known !== undefined) return known;
    const sprite = this.labelSpriteOf(text);
    const baseline =
      minimumTop === undefined
        ? LABEL_BASELINE
        : Math.max(LABEL_BASELINE, minimumTop + sprite.anchor[1] / this.pixelRatio);
    const style = this.style(sprite, selected, LABEL_CENTRE, baseline);
    this.labels.set(key, style);
    return style;
  }

  // A place name beside `around`, a pin's ink box; below keeps the pin label's baseline, which clears
  // the glow room too. `placed`: drawn where its layer put it, never decluttered (docs/ui.md 7.6).
  placeLabel(
    text: string,
    around: RestingBox,
    glowBottom: number,
    side: LabelSide,
    placed: boolean,
  ): Style {
    this.syncLanguage();
    const key = `${text}|${around.join(",")}|${glowBottom}|${side}|${placed}`;
    const known = this.labels.get(key);
    if (known !== undefined) return known;
    const sprite = this.labelSpriteOf(text);
    const width = sprite.canvas.width / this.pixelRatio;
    const height = sprite.canvas.height / this.pixelRatio;
    const baseline = sprite.anchor[1] / this.pixelRatio;
    const [left, top, right, bottom] = around;
    const middle = Math.round((top + bottom - height) / 2 + baseline);
    const [x, y] =
      side === "below"
        ? [LABEL_CENTRE, Math.max(LABEL_BASELINE, glowBottom + baseline)]
        : side === "above"
          ? [LABEL_CENTRE, Math.floor(top - height + baseline)]
          : side === "right"
            ? [Math.ceil(right + width / 2), middle]
            : [Math.floor(left - width / 2), middle];
    const style = this.made(
      new Style({
        image: iconOf(sprite, this.pixelRatio, x, y, placed ? "obstacle" : "declutter"),
      }),
    );
    this.labels.set(key, style);
    return style;
  }

  // Share one rasterised text canvas across all four candidate sides and placed/decluttered modes.
  private labelSpriteOf(text: string): Sprite {
    const known = this.labelSprites.get(text);
    if (known !== undefined) return known;
    const sprite = labelSprite(text, this.tokens, this.pixelRatio);
    this.labelSprites.set(text, sprite);
    return sprite;
  }

  // A box's centre on the symbol's lower edge, or the badge's.
  private below(pinType: string | undefined): number {
    const symbol = pinType === undefined ? undefined : this.art?.symbols.get(pinType);
    return symbol === undefined
      ? (BADGE_DIAMETER / 2) * this.pixelRatio
      : Math.ceil(
          ((symbol.viewBox[1] + symbol.viewBox[3]) * MAP_SCALE * this.pixelRatio) / TWIPS_PER_PIXEL,
        );
  }

  private withTick(
    styles: Style | Array<Style>,
    pinType: string | undefined,
    raised: boolean,
    found: boolean,
  ): Style | Array<Style> {
    if (!found) return styles;
    return [
      ...(Array.isArray(styles) ? styles : [styles]),
      this.style(tickSprite(this.below(pinType), this.tokens, this.pixelRatio), raised),
    ];
  }

  // A symbol's view box with its glow room, or else the image's box.
  restingBox(style: Style): RestingBox | undefined {
    return this.boxes.get(style) ?? imageBox(style);
  }

  // A symbol's view box, or else the image's box: what covers a name drawn under it.
  inkBox(style: Style): RestingBox | undefined {
    return this.inks.get(style) ?? imageBox(style);
  }

  // A spread's leader lines: the label's colour on the pins' outline (docs/ui.md section 7.2).
  leaderColours(): { readonly outline: string; readonly label: string } {
    return { outline: this.tokens.outline, label: this.tokens.label };
  }

  // How far every box made so far reaches round its anchor.
  reach(): RestingBox {
    return this.extent;
  }

  private widen(box: RestingBox | undefined): void {
    if (box === undefined) return;
    const [left, top, right, bottom] = box;
    const [l, t, r, b] = this.extent;
    this.extent = [Math.min(l, left), Math.min(t, top), Math.max(r, right), Math.max(b, bottom)];
  }

  private made(style: Style): Style {
    this.widen(imageBox(style));
    return style;
  }

  private clear(): void {
    this.cache.clear();
    this.plainPins.clear();
    this.labels.clear();
    this.labelSprites.clear();
  }

  private syncLanguage(): void {
    const next = this.language();
    if (next === this.lastLanguage) return;
    this.lastLanguage = next;
    this.clear();
  }

  private cached<V>(cache: Map<string, V>, key: string, make: () => V): V {
    this.syncLanguage();
    const known = cache.get(key);
    if (known !== undefined) return known;
    const style = make();
    cache.set(key, style);
    return style;
  }

  private symbolStyles(
    pinType: string,
    selected: boolean,
    hovered: boolean,
    found: boolean,
  ): Array<Style> | undefined {
    const disabled = disabledPinType(pinType);
    const rendered = found && this.art?.images.has(disabled) === true ? disabled : pinType;
    const symbol = this.art?.symbols.get(rendered);
    if (symbol === undefined) return undefined;
    const image = this.art?.images.get(rendered) ?? this.art?.loadImage?.(rendered);
    if (image === undefined) return undefined;
    const zIndex = selected || hovered ? SELECTED_Z : 0;
    const opacity = found && rendered === pinType ? FOUND_OPACITY : 1;
    const pin = this.made(
      new Style({ image: pinIcon(image, symbol.map, this.pixelRatio, opacity), zIndex }),
    );
    const [x, y, width, height] = symbol.viewBox;
    const perTwip = MAP_SCALE / TWIPS_PER_PIXEL;
    const box: RestingBox = [
      x * perTwip - GLOW_ROOM,
      y * perTwip - GLOW_ROOM,
      (x + width) * perTwip + GLOW_ROOM,
      (y + height) * perTwip + GLOW_ROOM,
    ];
    this.boxes.set(pin, box);
    this.inks.set(pin, symbolInkBox(symbol.viewBox));
    this.widen(box);
    const glow = this.glowStyle(selected, hovered, zIndex);
    return glow === undefined ? [pin] : [glow, pin];
  }

  private glowStyle(selected: boolean, hovered: boolean, zIndex: number): Style | undefined {
    const glow = selected || hovered ? this.art?.glow : undefined;
    if (glow === undefined) return undefined;
    const opacity = selected ? 1 : HOVER_GLOW_OPACITY;
    return this.made(new Style({ image: pictureIcon(glow.image, glow.picture, opacity), zIndex }));
  }

  // A badge has no selected look of its own; hovered, it takes the pins' hover glow.
  private badgeStyles(
    sprite: Sprite,
    selected: boolean,
    hovered: boolean,
    found: boolean,
  ): Style | Array<Style> {
    const badge = this.style(sprite, selected || hovered);
    if (found) badge.getImage()?.setOpacity(FOUND_OPACITY);
    const glow = selected ? undefined : this.glowStyle(false, hovered, SELECTED_Z);
    return glow === undefined ? badge : [glow, badge];
  }

  private badge(count: number): Sprite {
    return badgeSprite(formatNumber(count, this.language()), this.tokens, this.pixelRatio);
  }

  private style(sprite: Sprite, selected: boolean, right = 0, down = 0): Style {
    return this.made(
      new Style({
        image: iconOf(sprite, this.pixelRatio, right, down),
        zIndex: selected ? SELECTED_Z : 0,
      }),
    );
  }
}
