import { Icon, type Style } from "ol/style";
import { expect, test, vi } from "vitest";
import { PinStyles } from "../../src/map/symbols.ts";
import { readMapTokens } from "../../src/map/tokens.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";

const ART = await pinArtSet(["RoadSign"], [300, 300]);

/** The Icon of a style, or of each style of an array. */
const iconsOf = (style: Style | ReadonlyArray<Style>) =>
  (Array.isArray(style) ? style : [style]).map((each: Style) => each.getImage());

/** Each style the class makes, once for the same arguments. */
const allOf = (styles: PinStyles) => [
  styles.pin("RoadSign", false),
  styles.cluster(3, "RoadSign", false),
  styles.cluster(12, undefined, true),
  styles.label("Novigrad", false),
];

test("the same arguments give the same Style, until the tokens, the art or the language change", () => {
  const tokens = readMapTokens(document.documentElement);
  let language = "en";
  const styles = new PinStyles(ART, tokens, 1, () => language);
  const first = allOf(styles);
  expect(allOf(styles).map((style, index) => style === first[index])).toEqual([
    true,
    true,
    true,
    true,
  ]);
  styles.setTokens(tokens);
  const afterTokens = allOf(styles);
  expect(afterTokens.map((style, index) => style === first[index])).toEqual([
    false,
    false,
    false,
    false,
  ]);
  styles.setArt(ART);
  const afterArt = allOf(styles);
  expect(afterArt.map((style, index) => style === afterTokens[index])).toEqual([
    false,
    false,
    false,
    false,
  ]);
  language = "de";
  expect(allOf(styles).map((style, index) => style === afterArt[index])).toEqual([
    false,
    false,
    false,
    false,
  ]);
});

test("a pin is drawn from its decoded picture, the selected one over the glow's", () => {
  const styles = new PinStyles(ART, readMapTokens(document.documentElement), 2, () => "en");
  const ring = ART.images.get("RoadSign");
  const glow = ART.glow;
  const [pin] = iconsOf(styles.pin("RoadSign", false));
  if (!(pin instanceof Icon)) throw new Error("the pin is not an icon");
  // The file is drawn whole at its CSS size, anchored at the pin's anchor.
  expect([pin.getImage(2), pin.getSize(), pin.getScale(), pin.getAnchor()]).toEqual([
    ring,
    [83, 92],
    1,
    [...(ART.symbols.get("RoadSign")?.map.anchor ?? [])],
  ]);
  expect(iconsOf(styles.pin("RoadSign", true)).map((icon) => icon?.getImage(2))).toEqual([
    glow?.image,
    ring,
  ]);
  // A cluster of one type is its pin and the count's box beside it.
  expect(iconsOf(styles.cluster(3, "RoadSign", false))[0]?.getImage(2)).toBe(ring);
});

test("every image a pin style draws is its own hit-detection image, without a canvas read", () => {
  const styles = new PinStyles(ART, readMapTokens(document.documentElement), 2, () => "en");
  // OpenLayers' taint probe reads one pixel back per new image.
  const reads = vi.spyOn(CanvasRenderingContext2D.prototype, "getImageData");
  const icons = [
    ...allOf(styles),
    styles.pin("RoadSign", true),
    styles.pin("RoadSign", false, true, { number: 2, direction: "down" }),
    styles.cluster(3, "RoadSign", false, true),
  ].flatMap(iconsOf);
  expect(
    icons.map((icon) => icon !== null && icon.getHitDetectionImage() === icon.getImage(1)),
  ).toEqual(icons.map(() => true));
  expect(reads).not.toHaveBeenCalled();
  reads.mockRestore();
});

test("a found pin uses its disabled frame or dims its normal sprite", async () => {
  const fixture = await pinArtSet(["MonsterNest_1", "MonsterNestDisabled", "RoadSign"], [310, 300]);
  const disabledImage = fixture.glow?.image;
  if (disabledImage === undefined) throw new Error("Missing stand-in for disabled art");
  const images = new Map(fixture.images);
  images.set("MonsterNestDisabled", disabledImage);
  const art = { ...fixture, images };
  const styles = new PinStyles(art, readMapTokens(document.documentElement), 1, () => "en");
  const [disabled] = iconsOf(styles.pin("MonsterNest_1", false, false, undefined, true));
  const [dimmed] = iconsOf(styles.pin("RoadSign", false, false, undefined, true));
  expect(disabled instanceof Icon && disabled.getSrc()).toBe(disabledImage.src);
  expect(disabled?.getOpacity()).toBe(1);
  expect(dimmed instanceof Icon && dimmed.getSrc()).toBe(art.images.get("RoadSign")?.src);
  expect(dimmed?.getOpacity()).toBe(0.45);
});

test("a found pin, alone or a cluster, carries a tick box left of its centre, a level badge right of it", () => {
  const styles = new PinStyles(ART, readMapTokens(document.documentElement), 1, () => "en");
  const level = { number: 2, direction: "up" } as const;
  const plain = iconsOf(styles.pin("RoadSign", false, false, level));
  const found = iconsOf(styles.pin("RoadSign", false, false, level, true));
  expect(found).toHaveLength(plain.length + 1);
  const [tick, badge] = found.slice(-2);
  // OpenLayers anchors in the sprite's own pixels: a tick right of its anchor point lies left of the pin.
  const [tickX = 0] = tick?.getAnchor() ?? [];
  const [badgeX = 0] = badge?.getAnchor() ?? [];
  expect(tickX).toBeGreaterThan(tick?.getSize()?.[0] ?? Infinity);
  expect(badgeX).toBeLessThan(0);
  expect(iconsOf(styles.cluster(3, "RoadSign", false, false, true))).toHaveLength(
    iconsOf(styles.cluster(3, "RoadSign", false)).length + 1,
  );
  expect(iconsOf(styles.cluster(3, undefined, false, false, true))).toHaveLength(
    iconsOf(styles.cluster(3, undefined, false)).length + 1,
  );
});

test("a level badge always carries an arrow, down or up from the floor drawn", () => {
  const styles = new PinStyles(ART, readMapTokens(document.documentElement), 2, () => "en");
  const badge = (direction: "down" | "up") => {
    const icon = iconsOf(styles.pin("RoadSign", false, false, { number: 1, direction })).at(-1);
    const image = icon?.getImage(2);
    if (!(image instanceof HTMLCanvasElement)) throw new Error("the badge is not a canvas");
    return image;
  };
  // The rows inked in the leftmost inked column inside the frame: only the arrow's head reaches there.
  const headRows = (canvas: HTMLCanvasElement) => {
    const { width, height } = canvas;
    const data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
    const inked = (x: number, y: number) => data[(y * width + x) * 4]! > 120;
    const inside = { left: 4, right: width - 4, top: 4, bottom: height - 4 };
    for (let x = inside.left; x < inside.right; x += 1) {
      const rows: Array<number> = [];
      for (let y = inside.top; y < inside.bottom; y += 1) if (inked(x, y)) rows.push(y);
      if (rows.length > 0) return { rows, middle: height / 2 };
    }
    throw new Error("the badge has no ink");
  };
  const down = headRows(badge("down"));
  const up = headRows(badge("up"));
  expect(down.rows.every((y) => y > down.middle)).toBe(true);
  expect(up.rows.every((y) => y < up.middle)).toBe(true);
  expect(badge("down").width).toBe(badge("up").width);
});

test("a raster picture is drawn at its device size, scaled down by the ratio", async () => {
  const image = new Image(166, 184);
  image.src = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="166" height="184"/>')}`;
  await image.decode();
  const art = { ...ART, images: new Map([["RoadSign", image]]) };
  const [pin] = iconsOf(
    new PinStyles(art, readMapTokens(document.documentElement), 2, () => "en").pin(
      "RoadSign",
      false,
    ),
  );
  if (!(pin instanceof Icon)) throw new Error("the pin is not an icon");
  const anchor = ART.symbols.get("RoadSign")?.map.anchor ?? [0, 0];
  expect([pin.getSize(), pin.getScale(), pin.getAnchor()]).toEqual([
    [166, 184],
    0.5,
    [anchor[0] * 2, anchor[1] * 2],
  ]);
});

/** The rows of a canvas's darkest-to-brightest column of white ink, each the share of full alpha. */
function inkColumn(canvas: HTMLCanvasElement): ReadonlyArray<number> {
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const { data, width, height } = context.getImageData(0, 0, canvas.width, canvas.height);
  const alpha = (x: number, y: number): number => (data[(y * width + x) * 4 + 3] ?? 0) / 255;
  const sums = Array.from({ length: width }, (_, x) =>
    Array.from({ length: height }, (_, y) => alpha(x, y)).reduce((sum, value) => sum + value, 0),
  );
  const stem = sums.indexOf(Math.max(...sums));
  return Array.from({ length: height }, (_, y) => alpha(stem, y));
}

test("a label is set as the game's tfLabel: 23 px with the DOM's cap height, centred 2 px left of the pin, its baseline 34.68 px down (section 7.2)", async () => {
  await document.fonts.load("23px 'Sofia Sans Condensed Variable'");
  const ratio = 4;
  // At desktop size: phone widths scale labels down (section 7.6).
  const tokens = {
    ...readMapTokens(document.documentElement),
    shadow: "rgba(0, 0, 0, 0)",
    labelScale: 1,
  };
  const icon = new PinStyles(ART, tokens, ratio, () => "en").label("HHHH", false).getImage();
  if (!(icon instanceof Icon)) throw new Error("the label is not an icon");
  const canvas = icon.getImage(1);
  if (!(canvas instanceof HTMLCanvasElement)) throw new Error("the label is not a canvas");
  const anchor = icon.getAnchor();
  if (anchor === null) throw new Error("the label has no anchor");
  const [anchorX = 0, anchorY = 0] = anchor;
  const column = inkColumn(canvas);
  const first = column.findIndex((share) => share > 0.95);
  const last = column.findLastIndex((share) => share > 0.95);
  const capTop = first - (column[first - 1] ?? 0);
  const baseline = last + 1 + (column[last + 1] ?? 0);
  const context = canvas.getContext("2d");
  if (context === null) throw new Error("no 2d context");
  const { data, width } = context.getImageData(0, 0, canvas.width, canvas.height);
  const inked = Array.from({ length: width }, (_, x) =>
    column.some((_, y) => (data[(y * width + x) * 4 + 3] ?? 0) > 127),
  );
  const centre = (inked.indexOf(true) + inked.lastIndexOf(true) + 1) / 2;
  expect([
    (baseline - anchorY) / ratio,
    (baseline - capTop) / ratio,
    (centre - anchorX) / ratio,
  ]).toEqual([expect.closeTo(34.68, 1), expect.closeTo(0.707 * 23, 0), expect.closeTo(-2, 0)]);
});
