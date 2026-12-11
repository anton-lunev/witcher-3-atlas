// The pins' white-with-outline drawing kit and the corpse's skull. Free of Node imports, so a
// browser test can draw the skull.
import { Schema } from "effect";
import { PinLayer, PinSymbol } from "./model.ts";

/** The white pins' fill and outline: the movie's Container frame, white under a 10-twip `#343433` line. */
export const PIN_WHITE = "#ffffff";
export const PIN_OUTLINE = "#343433";
export const OUTLINE_TWIPS = 10;

/** A container that is a corpse. */
export const CORPSE = "Corpse";

export const decodeSymbol = Schema.decodeSync(PinSymbol);
const tenth = (value: number): number => Math.round(value * 10) / 10;
const point = ([x, y]: readonly [number, number]): string => `${tenth(x)} ${tenth(y)}`;

export type Point = readonly [number, number];

/** A closed outline through `corners`, each rounded by a quadratic curve `radius` long. */
export function roundedPath(corners: ReadonlyArray<Point>, radius: number): string {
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
export function whiteSymbol(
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

/** A corpse: a skull seen from the front, its eye sockets, nose and teeth dark in the white. */
export function skullSymbol() {
  const skull =
    "M-50 124L-50 96Q-50 80 -72 66Q-112 36 -112 -22Q-112 -128 0 -128Q112 -128 112 -22Q112 36 72 66Q50 80 50 96L50 124Q50 134 40 134L-40 134Q-50 134 -50 124Z";
  const socket = (side: 1 | -1) =>
    `M${side * 44} -34Q${side * 80} -34 ${side * 80} 0Q${side * 80} 28 ${side * 44} 28Q${side * 12} 28 ${side * 12} 0Q${side * 12} -34 ${side * 44} -34Z`;
  const nose = "M0 28Q-5 46 -20 66L20 66Q5 46 0 28Z";
  const gap = (x: number) => `M${x - 7} 96L${x + 7} 96L${x + 7} 134L${x - 7} 134Z`;
  return whiteSymbol(CORPSE, [skull], [socket(-1), socket(1), nose, gap(-17), gap(17)]);
}
