// Monster pins (docs/ui.md section 6.28): each bestiary entry's own 64 × 64 icon on a round plate
// in the white pins' look, drawn once per entry and device pixel ratio.
import { Effect } from "effect";
import { memoize } from "effect/Function";
import { Atom } from "effect/reactivity";
import { useState } from "react";
import {
  atlasRuntime,
  bestiaryAtom,
  MANIFEST_IDLE,
  monstersAtom,
  successOf,
  useOptionalDataAtom,
} from "../data/atlas-data.ts";
import type { BestiaryEntry, BestiaryId, RegionId } from "../data/schema.ts";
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

// Drawn on a canvas, then made an image: the pin layer's styles take images of a natural size.
async function plateImage(icon: HTMLImageElement | undefined, ratio: number) {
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
    context.save();
    context.clip();
    context.imageSmoothingQuality = "high";
    const side = 2 * ICON_RADIUS * ratio;
    context.drawImage(icon, middle - side / 2, middle - side / 2, side, side);
    context.restore();
  }
  return decodedImage(canvas.toDataURL());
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

export interface MonsterArt {
  readonly symbols: ReadonlyMap<string, MapSymbol>;
  readonly images: ReadonlyMap<string, HTMLImageElement>;
}

const monsterArt = (region: RegionId, ratio: number) =>
  atlasRuntime
    .atom((get) =>
      Effect.gen(function* () {
        const bestiary = yield* get.result(bestiaryAtom);
        const spawns = yield* get.result(monstersAtom(region));
        if (bestiary === undefined || spawns === undefined) return undefined;
        const byId = new Map(bestiary.entries.map((entry) => [entry.id, entry]));
        const used = new Set(spawns.spawns.flatMap(({ entries }) => entries.map((e) => e.entry)));
        // A missing or broken icon leaves the plate empty rather than the pin undrawn.
        const draw = (entry: BestiaryEntry) =>
          Effect.promise(async () => {
            const icon =
              entry.icon === undefined
                ? undefined
                : await decodedImage(`${import.meta.env.BASE_URL}${entry.icon}`).catch(
                    () => undefined,
                  );
            return [monsterPinType(entry.id), await plateImage(icon, ratio)] as const;
          });
        const images = yield* Effect.forEach(
          [...used].flatMap((id) => byId.get(id) ?? []),
          draw,
          { concurrency: "unbounded" },
        );
        const art: MonsterArt = {
          symbols: new Map(images.map(([pinType]) => [pinType, SYMBOL])),
          images: new Map(images),
        };
        return art;
      }),
    )
    .pipe(Atom.setIdleTTL(MANIFEST_IDLE));

const monsterArtFamily = Atom.family((region: RegionId) =>
  Atom.family((ratio: number) => monsterArt(region, ratio)),
);

// The selection glow is the pins' own, so a monster pin selects and hovers as every pin does.
const NO_PINS: Pick<PinArtSet, "glow"> = { glow: undefined };
const withGlow = memoize((art: MonsterArt) =>
  memoize((pins: Pick<PinArtSet, "glow">): MapArt => ({ ...art, glow: pins.glow })),
);

// Loaded once the map draws a monster pin, so a page with the group off fetches no icon.
export function useMonsterArt(
  enabled: boolean,
  region: RegionId,
  ratio: number,
  pins: PinArtSet | undefined,
): MapArt | undefined {
  const current = successOf(
    useOptionalDataAtom(enabled, monsterArtFamily(region)(artScale(ratio))),
  );
  const [kept, setKept] = useState<{ readonly region: RegionId; readonly art: MonsterArt }>();
  if (current !== undefined && current !== kept?.art) setKept({ region, art: current });
  const art = current ?? (kept?.region === region ? kept.art : undefined);
  return art === undefined ? undefined : withGlow(art)(pins ?? NO_PINS);
}
