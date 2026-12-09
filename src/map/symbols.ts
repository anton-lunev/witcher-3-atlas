// The OpenLayers styles of the pin layer: a pin, a cluster and a label, each drawn once per
// argument set into a canvas shown as an Icon at 1 / pixel ratio (docs/ui.md sections 7 and 12).
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import type { PinSymbol } from "../data/schema.ts";
import {
  canvasOf,
  context2d,
  glowRoom,
  MAP_SCALE,
  symbolSprite,
  TWIPS_PER_PIXEL,
  type PinArt,
  type Sprite,
} from "./pin-symbols.ts";
import type { MapTokens } from "./tokens.ts";

/** The cluster badge, which has no original (section 12): a disc of the legend row's band. */
const BADGE_DIAMETER = 30;
/** The legend counter's size. */
const BADGE_TEXT = 20;
/** The panel frame's line, drawn at least one device pixel wide. */
const BADGE_LINE = 0.9;
/** The game's pin label (section 7.2). */
const LABEL_SIZE = 22;

// The count box of a one-type cluster: its height and the room on each side of the count.
const COUNT_BOX_HEIGHT = 24;
const COUNT_BOX_INSET = 4;
// The count box starts this far right of the anchor (the prototype's placement).
const COUNT_BOX_OFFSET = 5;
// The label's shadow (section 7.2): blur 2 px, distance 1 px at 45°, drawn twice.
const LABEL_SHADOW_BLUR = 2;
const LABEL_SHADOW_DISTANCE = 1;
const LABEL_ROOM = 4;
// The selected pin is drawn above the others (section 7.2).
const SELECTED_Z = 1;

const fontOf = (size: number, tokens: MapTokens): string => `400 ${size}px ${tokens.font}`;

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
 * A symbol with the count in a box of the badge's look at its top inline-end corner: the box is
 * centred `above` device px over the anchor, and starts 5 px right of it.
 */
function countedSprite(
  base: Sprite,
  above: number,
  text: string,
  tokens: MapTokens,
  pixelRatio: number,
): Sprite {
  const line = badgeLine(pixelRatio);
  const boxWidth = Math.ceil(
    measureText(text, fontOf(BADGE_TEXT * pixelRatio, tokens)).width +
      2 * COUNT_BOX_INSET * pixelRatio,
  );
  const boxHeight = Math.ceil(COUNT_BOX_HEIGHT * pixelRatio);
  const boxLeft = base.anchor[0] + Math.round(COUNT_BOX_OFFSET * pixelRatio);
  // The rows the box needs above the base sprite's canvas.
  const raise = Math.max(0, Math.ceil(above + boxHeight / 2 - base.anchor[1]));
  const boxTop = base.anchor[1] + raise - above - boxHeight / 2;
  const canvas = canvasOf(
    Math.max(base.canvas.width, boxLeft + boxWidth),
    Math.max(base.canvas.height + raise, Math.ceil(boxTop + boxHeight)),
  );
  const context = context2d(canvas);
  context.drawImage(base.canvas, 0, raise);
  context.fillStyle = tokens.badgeFill;
  context.fillRect(boxLeft, boxTop, boxWidth, boxHeight);
  context.lineWidth = line;
  context.strokeStyle = tokens.badgeEdge;
  context.strokeRect(boxLeft + line / 2, boxTop + line / 2, boxWidth - line, boxHeight - line);
  drawCount(context, text, boxLeft + boxWidth / 2, boxTop + boxHeight / 2, tokens, pixelRatio);
  return { canvas, anchor: [base.anchor[0], base.anchor[1] + raise] };
}

/** The label: white text with the game's shadow drawn twice; its anchor is the middle of its top. */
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
  return { canvas, anchor: [canvas.width / 2, room] };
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
 * The styles of the pin layer, each made once for its arguments and kept until `setArt` or
 * `setTokens` clears them; a type's symbol is drawn once for its pin and all its clusters. A pin whose type has no symbol, or any pin while `art` is undefined,
 * is the badge with the count 1. Counts are formatted for `language()`, the current language,
 * which is part of every cache key.
 */
export class PinStyles {
  private readonly cache = new Map<string, Style>();
  /** The drawn symbol sprites by `${pinType}|${selected}`, cleared with the styles. */
  private readonly sprites = new Map<string, Sprite>();
  private readonly formats = new Map<string, Intl.NumberFormat>();
  private art: PinArt | undefined;
  private tokens: MapTokens;
  private readonly pixelRatio: number;
  private readonly language: () => string | undefined;

  constructor(
    art: PinArt | undefined,
    tokens: MapTokens,
    pixelRatio: number,
    language: () => string | undefined,
  ) {
    this.art = art;
    this.tokens = tokens;
    this.pixelRatio = pixelRatio;
    this.language = language;
  }

  setArt(art: PinArt | undefined): void {
    this.art = art;
    this.clear();
  }

  setTokens(tokens: MapTokens): void {
    this.tokens = tokens;
    this.clear();
  }

  pin(pinType: string, selected: boolean): Style {
    return this.cached(`pin|${pinType}|${selected}`, () => {
      const sprite = this.symbolSprite(pinType, selected) ?? this.badge(1);
      return this.style(sprite, selected);
    });
  }

  cluster(count: number, pinType: string | undefined, selected: boolean): Style {
    return this.cached(`cluster|${count}|${pinType ?? ""}|${selected}`, () => {
      const symbol = pinType === undefined ? undefined : this.symbol(pinType);
      const base = pinType === undefined ? undefined : this.symbolSprite(pinType, selected);
      if (symbol === undefined || base === undefined) {
        return this.style(this.badge(count), selected);
      }
      // The box is centred where the unselected sprite's glow room begins over the view box.
      const above =
        Math.ceil((-symbol.viewBox[1] * MAP_SCALE * this.pixelRatio) / TWIPS_PER_PIXEL) +
        glowRoom(this.pixelRatio);
      const text = this.countText(count);
      return this.style(countedSprite(base, above, text, this.tokens, this.pixelRatio), selected);
    });
  }

  label(text: string, pinType: string, selected: boolean): Style {
    return this.cached(`label|${text}|${pinType}|${selected}`, () => {
      const symbol = this.symbol(pinType);
      // Centred under the symbol's view box, or under the badge that stands for it, 1 px down.
      const toCss = (twips: number): number => (twips / TWIPS_PER_PIXEL) * MAP_SCALE;
      const [x, y, width, height] = symbol?.viewBox ?? [0, 0, 0, 0];
      const centre = symbol === undefined ? 0 : toCss(x + width / 2);
      const bottom = symbol === undefined ? BADGE_DIAMETER / 2 : toCss(y + height);
      return this.style(
        labelSprite(text, this.tokens, this.pixelRatio),
        selected,
        centre,
        bottom + 1,
      );
    });
  }

  private clear(): void {
    this.cache.clear();
    this.sprites.clear();
  }

  private cached(key: string, make: () => Style): Style {
    const keyed = `${this.language() ?? ""}|${key}`;
    const known = this.cache.get(keyed);
    if (known !== undefined) return known;
    const style = make();
    this.cache.set(keyed, style);
    return style;
  }

  /** The count in the current language's digits. */
  private countText(count: number): string {
    const language = this.language() ?? "";
    let format = this.formats.get(language);
    if (format === undefined) {
      format = new Intl.NumberFormat(language === "" ? undefined : language);
      this.formats.set(language, format);
    }
    return format.format(count);
  }

  private symbol(pinType: string): PinSymbol | undefined {
    return this.art?.symbols.get(pinType);
  }

  /** The type's symbol at the map scale, drawn once and shared by its pin and its clusters. */
  private symbolSprite(pinType: string, selected: boolean): Sprite | undefined {
    const symbol = this.symbol(pinType);
    if (symbol === undefined || this.art === undefined) return undefined;
    const key = `${pinType}|${selected}`;
    const known = this.sprites.get(key);
    if (known !== undefined) return known;
    const sprite = symbolSprite(
      symbol,
      this.art,
      this.tokens,
      this.pixelRatio,
      MAP_SCALE,
      selected,
    );
    this.sprites.set(key, sprite);
    return sprite;
  }

  private badge(count: number): Sprite {
    return badgeSprite(this.countText(count), this.tokens, this.pixelRatio);
  }

  /** The sprite's style, `right` and `down` CSS px off the point; the selected one drawn above. */
  private style(sprite: Sprite, selected: boolean, right = 0, down = 0): Style {
    return new Style({
      image: iconOf(sprite, this.pixelRatio, right, down),
      zIndex: selected ? SELECTED_Z : 0,
    });
  }
}
