import { Schema } from "effect";
import { BEEHIVE, HOLLOW_TREE } from "./collectibles.ts";
import { GWENT_PLAYER } from "./gwent.ts";
import { PinLayer, PinSymbol } from "./model.ts";
import type { PinSymbolSet } from "./pin-symbols.ts";
import type { CoverageCollector } from "./report.ts";

/** The larger side of a symbol drawn from another source, twips: as tall as the game's larger pins (docs/ui.md section 7.1). */
export const ICON_TWIPS = 320;

/** The white pins' fill and outline: the movie's Container frame, white under a 10-twip `#343433` line. */
const PIN_WHITE = "#ffffff";
export const PIN_OUTLINE = "#343433";
const OUTLINE_TWIPS = 10;

/** A container that is a corpse: the movie's frame of a killed enemy, whose cross it keeps. */
export const CORPSE = "Corpse";
export const ENEMY_DEAD_FRAME = "EnemyDead";
/** The corpse's cross: a white line inside the outline, both wider than the game's 20-twip line so it reads among the white pins. */
const CROSS_TWIPS = 30;

const decodeSymbol = Schema.decodeSync(PinSymbol);
const tenth = (value: number): number => Math.round(value * 10) / 10;
const point = ([x, y]: readonly [number, number]): string => `${tenth(x)} ${tenth(y)}`;

type Point = readonly [number, number];

/** A closed outline through `corners`, each rounded by a quadratic curve `radius` long. */
function roundedPath(corners: ReadonlyArray<Point>, radius: number): string {
  const towards = (from: Point, to: Point): Point => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const share = Math.min(radius / length, 0.5);
    return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
  };
  const parts = corners.map((corner, index) => {
    const before = corners[(index + corners.length - 1) % corners.length]!;
    const after = corners[(index + 1) % corners.length]!;
    return { start: towards(corner, before), corner, end: towards(corner, after) };
  });
  const [first, ...rest] = parts;
  if (first === undefined) return "";
  return `M${point(first.end)}${rest.map(({ start, corner, end }) => `L${point(start)}Q${point(corner)} ${point(end)}`).join("")}L${point(first.start)}Q${point(first.corner)} ${point(first.end)}Z`;
}

const pathPoints = (d: string): ReadonlyArray<Point> => {
  const numbers = (d.match(/-?\d+(?:\.\d)?/gu) ?? []).map(Number);
  return numbers.flatMap((value, index) =>
    index % 2 === 0 ? [[value, numbers[index + 1] ?? 0] as const] : [],
  );
};

/** The whole-twip box round `paths` grown by `reach` on each side; curves stay inside their control points. */
function boxOf(
  paths: ReadonlyArray<string>,
  reach: number,
): readonly [number, number, number, number] {
  const points = paths.flatMap(pathPoints);
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const left = Math.floor(Math.min(...xs) - reach);
  const top = Math.floor(Math.min(...ys) - reach);
  return [
    left,
    top,
    Math.ceil(Math.max(...xs) + reach) - left,
    Math.ceil(Math.max(...ys) + reach) - top,
  ];
}

type Layer = typeof PinLayer.Encoded;
const fill = (d: string, colour: string): Layer => ({ _tag: "Fill", d, paint: { colour } });
const line = (d: string, colour: string, width: number): Layer => ({
  _tag: "Stroke",
  d,
  paint: { colour },
  width,
  cap: "round",
  join: "round",
});
const outlined = (d: string): ReadonlyArray<Layer> => [
  fill(d, PIN_WHITE),
  line(d, PIN_OUTLINE, OUTLINE_TWIPS),
];

/** A symbol of white shapes in the pins' outline, then dark details over them. */
function whiteSymbol(
  id: string,
  [first, ...shapes]: readonly [string, ...Array<string>],
  details: ReadonlyArray<string> = [],
) {
  return decodeSymbol({
    id,
    frame: 0,
    viewBox: boxOf([first, ...shapes], OUTLINE_TWIPS / 2),
    layers: [
      fill(first, PIN_WHITE),
      line(first, PIN_OUTLINE, OUTLINE_TWIPS),
      ...shapes.flatMap(outlined),
      ...details.map((d) => fill(d, PIN_OUTLINE)),
    ],
  });
}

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

/** A corpse: the cross of the movie's `EnemyDead` frame without the enemy's picture, as a white line in the pins' outline. */
export function corpseSymbol(enemyDead: PinSymbol) {
  const [first, ...crosses] = enemyDead.layers.flatMap((layer) =>
    layer._tag === "Stroke" ? [layer.d] : [],
  );
  if (first === undefined) return undefined;
  const all = [first, ...crosses];
  return decodeSymbol({
    id: CORPSE,
    frame: enemyDead.frame,
    viewBox: boxOf(all, CROSS_TWIPS / 2 + OUTLINE_TWIPS),
    layers: [
      line(first, PIN_OUTLINE, CROSS_TWIPS + 2 * OUTLINE_TWIPS),
      ...crosses.map((d) => line(d, PIN_OUTLINE, CROSS_TWIPS + 2 * OUTLINE_TWIPS)),
      ...all.map((d) => line(d, PIN_WHITE, CROSS_TWIPS)),
    ],
  });
}

/**
 * The symbols the world map movie lacks: a hollow tree, a beehive and a Gwent player among
 * `pinTypes` drawn by the atlas in the white pins' style (the game has no pin for them), and a
 * corpse from the movie's `EnemyDead` frame in `set`, which a missing frame leaves unresolved.
 */
export function collectibleSymbols(
  set: PinSymbolSet,
  pinTypes: ReadonlySet<string>,
  coverage: CoverageCollector,
): PinSymbolSet {
  const drawn = [
    [HOLLOW_TREE, hollowTreeSymbol],
    [BEEHIVE, honeycombSymbol],
    [GWENT_PLAYER, gwentSymbol],
  ] as const;
  const symbols: Array<PinSymbol> = drawn.flatMap(([id, draw]) =>
    pinTypes.has(id) ? [draw()] : [],
  );
  const enemyDead = set.symbols.find((symbol) => symbol.id === ENEMY_DEAD_FRAME);
  const corpse = enemyDead === undefined ? undefined : corpseSymbol(enemyDead);
  if (corpse === undefined) {
    coverage.unresolved({
      kind: "pin-symbol",
      reference: CORPSE,
      reason: `the movie has no ${ENEMY_DEAD_FRAME} frame; drawn as a badge`,
    });
  } else {
    symbols.push(corpse);
  }
  return { symbols, skipped: [], bitmaps: new Map() };
}
