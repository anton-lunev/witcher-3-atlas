import { memoize } from "effect/Function";
import type { BestiaryArtFile, BestiaryFile, BestiaryId } from "../data/schema.ts";
import { artScale } from "../ui/gameUi.tsx";
import type { MapArt, MapSymbol, PinArtSet } from "./pin-art.ts";
import { MAP_SCALE, TWIPS_PER_PIXEL } from "./pin-symbols.ts";

// docs/ui.md section 6.28: the plate's size in CSS px, the white pins' largest side of 320 twips
// at the map's scale, rounded; its rings; and the icon's circle inside them.
export const MONSTER_PIN_SIZE = 32;
const OUTLINE = 1;
const RING = 2;
const ICON_RADIUS = MONSTER_PIN_SIZE / 2 - OUTLINE - RING;
// docs/ui.md section 7.4: the white pins' outline.
const OUTLINE_COLOUR = "#343433";
const RING_COLOUR = "#ffffff";
// The game's panel fill, under an icon's transparent corners.
const PLATE_FILL = "#0e0d0c";

export const monsterPinType = (entry: BestiaryId): string => `Monster:${entry}`;

const decodedImage = async (url: string): Promise<HTMLImageElement> => {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
};

function plateImage(icon: BestiaryArtFile | undefined, ratio: number, redraw: () => void) {
  const size = MONSTER_PIN_SIZE * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("a canvas without a 2d context");
  const middle = size / 2;
  const circle = (radius: number) => {
    context.beginPath();
    context.arc(middle, middle, radius * ratio, 0, 2 * Math.PI);
  };
  circle(MONSTER_PIN_SIZE / 2);
  context.fillStyle = OUTLINE_COLOUR;
  context.fill();
  circle(MONSTER_PIN_SIZE / 2 - OUTLINE);
  context.fillStyle = RING_COLOUR;
  context.fill();
  circle(ICON_RADIUS);
  context.fillStyle = OUTLINE_COLOUR;
  context.fill();
  circle(ICON_RADIUS - OUTLINE / 2);
  context.fillStyle = PLATE_FILL;
  context.fill();
  if (icon !== undefined) {
    // OpenLayers keeps the canvas in its styles, so a failed decode can leave the plate as is.
    void decodedImage(`${import.meta.env.BASE_URL}${icon}`).then(
      (image) => {
        context.save();
        context.clip();
        context.imageSmoothingQuality = "high";
        const side = 2 * ICON_RADIUS * ratio;
        context.drawImage(image, middle - side / 2, middle - side / 2, side, side);
        context.restore();
        redraw();
      },
      () => undefined,
    );
  }
  return canvas;
}

const TWIPS = TWIPS_PER_PIXEL / MAP_SCALE;
const HALF = Math.round((MONSTER_PIN_SIZE / 2) * TWIPS);

const SYMBOL: MapSymbol = {
  viewBox: [-HALF, -HALF, 2 * HALF, 2 * HALF],
  map: {
    width: MONSTER_PIN_SIZE,
    height: MONSTER_PIN_SIZE,
    anchor: [MONSTER_PIN_SIZE / 2, MONSTER_PIN_SIZE / 2],
  },
};

type MonsterArt = Omit<MapArt, "glow">;

const platesOf = memoize((bestiary: BestiaryFile) => {
  const icons = new Map(bestiary.entries.map((entry) => [monsterPinType(entry.id), entry.icon]));
  const symbols = new Map([...icons.keys()].map((type) => [type, SYMBOL]));
  const scales = new Map<number, MonsterArt>();
  return (scale: number): MonsterArt => {
    const known = scales.get(scale);
    if (known !== undefined) return known;
    const images = new Map<string, HTMLCanvasElement>();
    const listeners = new Set<() => void>();
    const art: MonsterArt = {
      symbols,
      images,
      loadImage: (type) => {
        const plate = plateImage(icons.get(type), scale, () => {
          for (const listener of listeners) listener();
        });
        images.set(type, plate);
        return plate;
      },
      onImageLoad: (redraw) => {
        listeners.add(redraw);
        return () => listeners.delete(redraw);
      },
    };
    scales.set(scale, art);
    return art;
  };
});

// The selection glow is the pins' own, so a monster pin selects and hovers as every pin does.
const NO_PINS: Pick<PinArtSet, "glow"> = { glow: undefined };
const withGlow = memoize((art: MonsterArt) =>
  memoize((pins: Pick<PinArtSet, "glow">): MapArt => ({ ...art, glow: pins.glow })),
);

const withNestArt = memoize((monsters: MapArt) =>
  memoize((pins: PinArtSet): MapArt => ({
    ...monsters,
    symbols: new Map([...pins.symbols, ...monsters.symbols]),
    images: pins.images,
    loadImage: (type) => {
      const image = monsters.images.get(type);
      return image instanceof HTMLCanvasElement ? image : monsters.loadImage?.(type);
    },
  })),
);

export const monsterViewArt = (monsters: MapArt | undefined, pins: PinArtSet | undefined) =>
  monsters === undefined || pins === undefined ? (monsters ?? pins) : withNestArt(monsters)(pins);

export function monsterPinArt(
  bestiary: BestiaryFile,
  ratio: number,
  pins: PinArtSet | undefined,
): MapArt {
  return withGlow(platesOf(bestiary)(artScale(ratio)))(pins ?? NO_PINS);
}
