// The OpenLayers styles of the pin layer: a pin, a cluster and a label, each drawn once per
// argument set into a canvas shown as an Icon at 1 / pixel ratio (docs/ui.md sections 7 and 12).
import Icon from "ol/style/Icon";
import Style from "ol/style/Style";
import type { PinSymbol } from "../data/schema.ts";
import { MAP_SCALE, symbolSprite, type PinArt, type Sprite } from "./pin-symbols.ts";
import type { MapTokens } from "./tokens.ts";

/** The cluster badge, which has no original (section 12): a disc of the legend row's band. */
export const BADGE_DIAMETER = 30;
/** The legend counter's size. */
export const BADGE_TEXT = 20;
/** The panel frame's line, drawn at least one device pixel wide. */
export const BADGE_LINE = 0.9;
/** The game's pin label (section 7.2). */
export const LABEL_SIZE = 22;

// The count box of a one-type cluster: its height and the room on each side of the count.
const COUNT_BOX_HEIGHT = 24;
const COUNT_BOX_INSET = 4;
// The count box starts this far right of the anchor (the prototype's placement).
const COUNT_BOX_OFFSET = 5;
// The label's shadow (section 7.2): blur 2 px, distance 1 px at 45°, drawn twice.
const LABEL_SHADOW_BLUR = 2;
const LABEL_SHADOW_DISTANCE = 1;
const LABEL_ROOM = 4;
const TWIPS_PER_PIXEL = 20;
// The selected pin is drawn above the others (section 7.2).
const SELECTED_Z = 1;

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

const fontOf = (size: number, tokens: MapTokens): string => `400 ${size}px ${tokens.font}`;

const textWidth = (text: string, font: string): number => {
  const context = context2d(canvasOf(1, 1));
  context.font = font;
  return context.measureText(text).width;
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
function badgeSprite(count: number, tokens: MapTokens, pixelRatio: number): Sprite {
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
  drawCount(context, String(count), centre, centre, tokens, pixelRatio);
  return { canvas, anchor: [centre, centre] };
}

/** A symbol with the count in a box of the badge's look at its top inline-end corner. */
function countedSprite(base: Sprite, count: number, tokens: MapTokens, pixelRatio: number): Sprite {
  const text = String(count);
  const line = badgeLine(pixelRatio);
  const boxWidth = Math.ceil(
    textWidth(text, fontOf(BADGE_TEXT * pixelRatio, tokens)) + 2 * COUNT_BOX_INSET * pixelRatio,
  );
  const boxHeight = Math.ceil(COUNT_BOX_HEIGHT * pixelRatio);
  const boxLeft = base.anchor[0] + Math.round(COUNT_BOX_OFFSET * pixelRatio);
  const below = Math.ceil(boxHeight / 2);
  const canvas = canvasOf(
    Math.max(base.canvas.width, boxLeft + boxWidth),
    base.canvas.height + below,
  );
  const context = context2d(canvas);
  context.drawImage(base.canvas, 0, below);
  context.fillStyle = tokens.badgeFill;
  context.fillRect(boxLeft, 0, boxWidth, boxHeight);
  context.lineWidth = line;
  context.strokeStyle = tokens.badgeEdge;
  context.strokeRect(boxLeft + line / 2, line / 2, boxWidth - line, boxHeight - line);
  drawCount(context, text, boxLeft + boxWidth / 2, boxHeight / 2, tokens, pixelRatio);
  return { canvas, anchor: [base.anchor[0], base.anchor[1] + below] };
}

/** The label: white text with the game's shadow drawn twice; its anchor is the middle of its top. */
function labelSprite(text: string, tokens: MapTokens, pixelRatio: number): Sprite {
  const font = fontOf(LABEL_SIZE * pixelRatio, tokens);
  const measure = context2d(canvasOf(1, 1));
  measure.font = font;
  const metrics = measure.measureText(text);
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

const iconOf = (sprite: Sprite, pixelRatio: number, down = 0): Icon =>
  new Icon({
    img: sprite.canvas,
    size: [sprite.canvas.width, sprite.canvas.height],
    anchor: [sprite.anchor[0], sprite.anchor[1] - down * pixelRatio],
    anchorXUnits: "pixels",
    anchorYUnits: "pixels",
    scale: 1 / pixelRatio,
  });

/**
 * The styles of the pin layer, each made once for its arguments and kept until `setArt` or
 * `setTokens` clears them. A pin whose type has no symbol, or any pin while `art` is undefined,
 * is the badge with the count 1.
 */
export class PinStyles {
  private readonly cache = new Map<string, Style>();
  private art: PinArt | undefined;
  private tokens: MapTokens;
  private readonly pixelRatio: number;

  constructor(art: PinArt | undefined, tokens: MapTokens, pixelRatio: number) {
    this.art = art;
    this.tokens = tokens;
    this.pixelRatio = pixelRatio;
  }

  setArt(art: PinArt | undefined): void {
    this.art = art;
    this.cache.clear();
  }

  setTokens(tokens: MapTokens): void {
    this.tokens = tokens;
    this.cache.clear();
  }

  pin(pinType: string, selected: boolean): Style {
    return this.cached(`pin|${pinType}|${selected}`, () => {
      const sprite = this.symbolSprite(pinType, selected) ?? this.badge(1);
      return this.style(sprite, selected);
    });
  }

  cluster(count: number, pinType: string | undefined, selected: boolean): Style {
    return this.cached(`cluster|${count}|${pinType ?? ""}|${selected}`, () => {
      const base = pinType === undefined ? undefined : this.symbolSprite(pinType, selected);
      const sprite =
        base === undefined
          ? this.badge(count)
          : countedSprite(base, count, this.tokens, this.pixelRatio);
      return this.style(sprite, selected);
    });
  }

  label(text: string, pinType: string, selected: boolean): Style {
    return this.cached(`label|${text}|${pinType}|${selected}`, () => {
      const symbol = this.symbol(pinType);
      // Under the symbol's view box, or under the badge that stands for it, 1 px down.
      const bottom =
        symbol === undefined
          ? BADGE_DIAMETER / 2
          : ((symbol.viewBox[1] + symbol.viewBox[3]) / TWIPS_PER_PIXEL) * MAP_SCALE;
      const sprite = labelSprite(text, this.tokens, this.pixelRatio);
      return new Style({
        image: iconOf(sprite, this.pixelRatio, bottom + 1),
        zIndex: selected ? SELECTED_Z : 0,
      });
    });
  }

  private cached(key: string, make: () => Style): Style {
    const known = this.cache.get(key);
    if (known !== undefined) return known;
    const style = make();
    this.cache.set(key, style);
    return style;
  }

  private symbol(pinType: string): PinSymbol | undefined {
    return this.art?.symbols.get(pinType);
  }

  private symbolSprite(pinType: string, selected: boolean): Sprite | undefined {
    const symbol = this.symbol(pinType);
    if (symbol === undefined || this.art === undefined) return undefined;
    return symbolSprite(symbol, this.art, this.tokens, this.pixelRatio, MAP_SCALE, selected);
  }

  private badge(count: number): Sprite {
    return badgeSprite(count, this.tokens, this.pixelRatio);
  }

  private style(sprite: Sprite, selected: boolean): Style {
    return new Style({
      image: iconOf(sprite, this.pixelRatio),
      zIndex: selected ? SELECTED_Z : 0,
    });
  }
}
