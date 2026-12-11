import { BEEHIVE, HOLLOW_TREE } from "./collectibles.ts";
import { GWENT_PLAYER } from "./gwent.ts";
import type { PinSymbol } from "./model.ts";
import { roundedPath, skullSymbol, whiteSymbol, type Point } from "./white-pin.ts";

/** The larger side of a symbol drawn from another source, twips: as tall as the game's larger pins (docs/ui.md section 7.1). */
export const ICON_TWIPS = 320;

/** Pointy-top hexagon cells of a comb, 70 twips from centre to corner. */
const HEX_RADIUS = 70;
const hexagon = ([cx, cy]: Point): string => {
  const corners = Array.from({ length: 6 }, (_, index): Point => {
    const angle = ((60 * index - 90) * Math.PI) / 180;
    return [cx + HEX_RADIUS * Math.cos(angle), cy + HEX_RADIUS * Math.sin(angle)];
  });
  return roundedPath(corners, 6);
};

/** A beehive: three cells of honeycomb, two below and one above. */
export function honeycombSymbol() {
  const across = (Math.sqrt(3) * HEX_RADIUS) / 2;
  const down = (1.5 * HEX_RADIUS) / 2;
  return whiteSymbol(BEEHIVE, [
    hexagon([-across, down]),
    hexagon([across, down]),
    hexagon([0, -down]),
  ]);
}

/** A hollow tree: a forked trunk on flared roots, the hollow a dark oval in it. */
export function hollowTreeSymbol() {
  const trunk =
    "M-115 128Q-62 112 -56 62L-52 -38Q-88 -70 -112 -118L-86 -130Q-64 -92 -30 -72L-28 -126L4 -130L8 -80Q40 -98 72 -136L100 -122Q76 -84 46 -44L52 62Q58 112 115 128Z";
  const hollow = "M0 -2Q24 -2 24 40Q24 82 0 82Q-24 82 -24 40Q-24 -2 0 -2Z";
  return whiteSymbol(HOLLOW_TREE, [trunk], [hollow]);
}

/** Card sizes of the fanned deck, twips, and the turn of the outer cards about a point below. */
const CARD_WIDTH = 132;
const CARD_HEIGHT = 190;
const FAN_DEGREES = 20;
const CARD_TOP = -104;
const FAN_PIVOT: Point = [0, 120];

const card = (degrees: number): string => {
  const turn = (degrees * Math.PI) / 180;
  const top = CARD_TOP;
  const corners: ReadonlyArray<Point> = [
    [-CARD_WIDTH / 2, top],
    [CARD_WIDTH / 2, top],
    [CARD_WIDTH / 2, top + CARD_HEIGHT],
    [-CARD_WIDTH / 2, top + CARD_HEIGHT],
  ];
  return roundedPath(
    corners.map(([x, y]): Point => {
      const dx = x - FAN_PIVOT[0];
      const dy = y - FAN_PIVOT[1];
      return [
        FAN_PIVOT[0] + dx * Math.cos(turn) - dy * Math.sin(turn),
        FAN_PIVOT[1] + dx * Math.sin(turn) + dy * Math.cos(turn),
      ];
    }),
    14,
  );
};

/** A Gwent player: three cards fanned as the game's deck picture `cg700_base_deck` holds them, a pip on the front card. */
export function gwentSymbol() {
  const pip = "M0 -42L26 -8L0 26L-26 -8Z";
  return whiteSymbol(GWENT_PLAYER, [card(-FAN_DEGREES), card(FAN_DEGREES), card(0)], [pip]);
}

/** The symbols the world map movie lacks, drawn by the atlas in the white pins' style: a skull for a corpse and, among `pinTypes`, a hollow tree, a beehive and a Gwent player. */
export function collectibleSymbols(pinTypes: ReadonlySet<string>): ReadonlyArray<PinSymbol> {
  const drawn = [
    [HOLLOW_TREE, hollowTreeSymbol],
    [BEEHIVE, honeycombSymbol],
    [GWENT_PLAYER, gwentSymbol],
  ] as const;
  return [...drawn.flatMap(([id, draw]) => (pinTypes.has(id) ? [draw()] : [])), skullSymbol()];
}
