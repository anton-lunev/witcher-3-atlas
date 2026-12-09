// The OpenLayers styles of the pin layer (docs/ui.md sections 7 and 12): a pin is its picture, the
// extractor's file for the map's pixel ratio, drawn over the selection glow's picture when selected;
// the atlas's own badge, a one-type cluster's count box and a label are drawn once per argument set
// into a canvas shown as an Icon at 1 / pixel ratio. Canvas is used only here, inside the map.
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import type { PinPicture } from "../data/schema.ts";
import { formatNumber } from "../i18n/numbers.ts";
import type { PinArtSet } from "./pin-art.ts";
import { MAP_SCALE, TWIPS_PER_PIXEL } from "./pin-symbols.ts";
import type { MapTokens } from "./tokens.ts";

interface Sprite {
  readonly canvas: HTMLCanvasElement;
  /** The point the sprite is placed by, in canvas pixels. */
  readonly anchor: readonly [number, number];
}

/** The canvas's 2d context; a canvas always has one unless another kind was asked for first. */
const context2d = (canvas: HTMLCanvasElement): CanvasRenderingContext2D => {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("a canvas without a 2d context");
  return context;
};

/** A new canvas of `width` × `height` pixels. */
const canvasOf = (width: number, height: number): HTMLCanvasElement => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

/** CSS px round a pin's symbol that its resting box holds, as the selection glow's room, section 7.1. */
const GLOW_ROOM = 8;

/** The cluster badge, which has no original (section 12): a disc of the legend row's band. */
const BADGE_DIAMETER = 30;
/** The legend counter's size. */
const BADGE_TEXT = 20;
/** The panel frame's line, drawn at least one device pixel wide. */
const BADGE_LINE = 0.9;
/**
 * The game's pin label (section 7.2): `tfLabel` of StaticMapPinBase (worldmap 567), 23 px, centred
 * on x −2 (the field from −241, 478 wide), its baseline 34.68 px below the pin's point (the field
 * at y 12.35, then the 2 px gutter and 18100 / 20480 × 23). The field is not scaled with the icon.
 */
const LABEL_SIZE = 23;
const LABEL_CENTRE = -2;
const LABEL_BASELINE = 34.68;

// The count box of a one-type cluster: its height and the room on each side of the count.
const COUNT_BOX_HEIGHT = 24;
const COUNT_BOX_INSET = 4;
// The count box starts this far right of the anchor (the prototype's placement).
const COUNT_BOX_OFFSET = 5;
// The label's shadow (section 7.2): blur 2 × 2 px in 3 passes, distance 1 px at 45°, strength 2,
// drawn twice. Three passes of a box blur 2 px wide have σ = √(3 × (2² − 1) / 12) = 0.866 px, and
// a canvas shadow's blur is 2σ.
const LABEL_SHADOW_BLUR = 2 * Math.sqrt((3 * (2 ** 2 - 1)) / 12);
const LABEL_SHADOW_DISTANCE = 1;
const LABEL_ROOM = 4;
// The selected pin is drawn above the others (section 7.2).
const SELECTED_Z = 1;

const fontOf = (size: number, tokens: MapTokens): string =>
  `400 ${size * tokens.fontScale}px ${tokens.font}`;

let measuring: CanvasRenderingContext2D | undefined;

/** The metrics of `text` in `font`, from one measuring context. */
const measureText = (text: string, font: string): TextMetrics => {
  measuring ??= context2d(canvasOf(1, 1));
  measuring.font = font;
  return measuring.measureText(text);
};

/** The badge's line in device pixels: at least one. */
const badgeLine = (pixelRatio: number): number => Math.max(1, BADGE_LINE * pixelRatio);

/** The count, centred at (x, y) in the badge's text look. */
function drawCount(
  context: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  tokens: MapTokens,
  pixelRatio: number,
): void {
  context.font = fontOf(BADGE_TEXT * pixelRatio, tokens);
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillStyle = tokens.badgeText;
  context.fillText(text, x, y + 0.5 * pixelRatio);
}

/** Section 12's badge: a disc in the row band with the frame's line, the count centred. */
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

/**
 * The count in a box of the badge's look, as a sprite whose anchor is the pin's anchor: the box
 * is centred `above` device px over it and starts 5 px right of it.
 */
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

/** The label: white text with the game's shadow drawn twice; its anchor is the middle of its baseline. */
function labelSprite(text: string, tokens: MapTokens, pixelRatio: number): Sprite {
  const font = fontOf(LABEL_SIZE * pixelRatio, tokens);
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

/** The sprite as an Icon; `right` and `down` CSS px move it off the feature's point. */
const iconOf = (sprite: Sprite, pixelRatio: number, right = 0, down = 0): Icon =>
  new Icon({
    img: sprite.canvas,
    size: [sprite.canvas.width, sprite.canvas.height],
    anchor: [sprite.anchor[0] - right * pixelRatio, sprite.anchor[1] - down * pixelRatio],
    anchorXUnits: "pixels",
    anchorYUnits: "pixels",
    scale: 1 / pixelRatio,
  });

/**
 * A picture's file as an Icon at its CSS size, anchored at the pin's anchor. The file for the pixel
 * ratio is drawn whole: an SVG at its CSS size, which the canvas draws at the device resolution, a
 * raster at its device size scaled down by the ratio. OpenLayers draws it at a whole device pixel,
 * so its pixels fall one to one on the screen's (measured against the same file in an `img`).
 */
const pictureIcon = (image: HTMLImageElement, picture: PinPicture): Icon => {
  const perCss = image.naturalWidth / picture.width;
  return new Icon({
    img: image,
    size: [image.naturalWidth, image.naturalHeight],
    anchor: [picture.anchor[0] * perCss, picture.anchor[1] * perCss],
    anchorXUnits: "pixels",
    anchorYUnits: "pixels",
    scale: 1 / perCss,
  });
};

/** A box round the anchor in CSS px: left, top, right, bottom. */
export type RestingBox = readonly [number, number, number, number];

/**
 * The styles of the pin layer, each made once for its arguments and kept until `setArt` or
 * `setTokens` clears them. A pin whose type has no picture, or any pin while `art` is undefined,
 * is the badge with the count 1. Counts are formatted for `language()`, the current language,
 * which is part of every cache key.
 */
export class PinStyles {
  private readonly cache = new Map<string, Style | Array<Style>>();
  private readonly labels = new Map<string, Style>();
  /** The box a pin's style takes for hits at rest: its symbol and the glow's room round it. */
  private readonly boxes = new WeakMap<Style, RestingBox>();
  private art: PinArtSet | undefined;
  private tokens: MapTokens;
  private readonly pixelRatio: number;
  private readonly language: () => string | undefined;

  constructor(
    art: PinArtSet | undefined,
    tokens: MapTokens,
    pixelRatio: number,
    language: () => string | undefined,
  ) {
    this.art = art;
    this.tokens = tokens;
    this.pixelRatio = pixelRatio;
    this.language = language;
  }

  setArt(art: PinArtSet | undefined): void {
    this.art = art;
    this.clear();
  }

  setTokens(tokens: MapTokens): void {
    this.tokens = tokens;
    this.clear();
  }

  pin(pinType: string, selected: boolean): Style | Array<Style> {
    return this.cached(
      this.cache,
      `pin|${pinType}|${selected}`,
      () => this.symbolStyles(pinType, selected) ?? this.style(this.badge(1), selected),
    );
  }

  cluster(count: number, pinType: string | undefined, selected: boolean): Style | Array<Style> {
    return this.cached(this.cache, `cluster|${count}|${pinType ?? ""}|${selected}`, () => {
      const symbol = pinType === undefined ? undefined : this.art?.symbols.get(pinType);
      const base = pinType === undefined ? undefined : this.symbolStyles(pinType, selected);
      if (symbol === undefined || base === undefined) {
        return this.style(this.badge(count), selected);
      }
      // The box is centred where the symbol's resting box begins over its view box.
      const above =
        Math.ceil((-symbol.viewBox[1] * MAP_SCALE * this.pixelRatio) / TWIPS_PER_PIXEL) +
        Math.ceil(GLOW_ROOM * this.pixelRatio);
      const text = formatNumber(count, this.language());
      return [
        ...base,
        this.style(countSprite(above, text, this.tokens, this.pixelRatio), selected),
      ];
    });
  }

  label(text: string, selected: boolean): Style {
    return this.cached(this.labels, `${text}|${selected}`, () =>
      this.style(
        labelSprite(text, this.tokens, this.pixelRatio),
        selected,
        LABEL_CENTRE,
        LABEL_BASELINE,
      ),
    );
  }

  /** The box `style` takes for hits at rest, when it is a pin's picture; undefined otherwise. */
  restingBox(style: Style): RestingBox | undefined {
    return this.boxes.get(style);
  }

  private clear(): void {
    this.cache.clear();
    this.labels.clear();
  }

  private cached<V>(cache: Map<string, V>, key: string, make: () => V): V {
    const keyed = `${this.language() ?? ""}|${key}`;
    const known = cache.get(keyed);
    if (known !== undefined) return known;
    const style = make();
    cache.set(keyed, style);
    return style;
  }

  /**
   * The type's picture at the map's scale, over the glow's picture when selected; undefined when
   * the type has no picture. The selected pin is drawn above the others (section 7.2).
   */
  private symbolStyles(pinType: string, selected: boolean): Array<Style> | undefined {
    const symbol = this.art?.symbols.get(pinType);
    const image = this.art?.images.get(pinType);
    if (symbol === undefined || image === undefined) return undefined;
    const zIndex = selected ? SELECTED_Z : 0;
    const pin = new Style({ image: pictureIcon(image, symbol.map), zIndex });
    const [x, y, width, height] = symbol.viewBox;
    const perTwip = MAP_SCALE / TWIPS_PER_PIXEL;
    this.boxes.set(pin, [
      x * perTwip - GLOW_ROOM,
      y * perTwip - GLOW_ROOM,
      (x + width) * perTwip + GLOW_ROOM,
      (y + height) * perTwip + GLOW_ROOM,
    ]);
    const glow = selected ? this.art?.glow : undefined;
    return glow === undefined
      ? [pin]
      : [new Style({ image: pictureIcon(glow.image, glow.picture), zIndex }), pin];
  }

  private badge(count: number): Sprite {
    return badgeSprite(formatNumber(count, this.language()), this.tokens, this.pixelRatio);
  }

  /** The sprite's style, `right` and `down` CSS px off the point; the selected one drawn above. */
  private style(sprite: Sprite, selected: boolean, right = 0, down = 0): Style {
    return new Style({
      image: iconOf(sprite, this.pixelRatio, right, down),
      zIndex: selected ? SELECTED_Z : 0,
    });
  }
}
