import Feature from "ol/Feature";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import OlMap from "ol/Map";
import { Projection } from "ol/proj";
import VectorSource from "ol/source/Vector";
import { Icon, Style as OlStyle, type Style } from "ol/style";
import View from "ol/View";
import { expect, test } from "vitest";
import { PinStyles, pictureIcon, pinIcon, pinRaster } from "../../src/map/symbols.ts";
import { readMapTokens } from "../../src/map/tokens.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";

const ART = await pinArtSet(["RoadSign"], [300, 300]);

/** The Icon of a style, or of each style of an array. */
const iconsOf = (style: Style | ReadonlyArray<Style>) =>
  (Array.isArray(style) ? style : [style]).map((each: Style) => each.getImage());

test("a pin is drawn from its decoded picture, the selected one over the glow's", () => {
  const styles = new PinStyles(ART, readMapTokens(document.documentElement), 2, () => "en");
  const picture = ART.symbols.get("RoadSign")?.map;
  const svg = ART.images.get("RoadSign");
  if (picture === undefined || svg === undefined) throw new Error("no RoadSign art");
  const ring = pinRaster(svg, picture, 2);
  const glow = ART.glow;
  const [pin] = iconsOf(styles.pin("RoadSign", false));
  if (!(pin instanceof Icon)) throw new Error("the pin is not an icon");
  // The file drawn once at the map's ratio, blitted at its CSS size round the pin's anchor.
  expect([pin.getImage(2), pin.getSize(), pin.getScale(), pin.getAnchor()]).toEqual([
    ring,
    [166, 184],
    0.5,
    picture.anchor.map((at) => at * 2),
  ]);
  expect(iconsOf(styles.pin("RoadSign", true)).map((icon) => icon?.getImage(2))).toEqual([
    glow?.image,
    ring,
  ]);
  // A cluster of one type is its pin and the count's box beside it.
  expect(iconsOf(styles.cluster(3, "RoadSign", false))[0]?.getImage(2)).toBe(ring);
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
  const raster = (id: string, image: HTMLImageElement | undefined) => {
    const picture = art.symbols.get(id)?.map;
    return picture === undefined || image === undefined ? undefined : pinRaster(image, picture, 1);
  };
  expect(disabled?.getImage(1)).toBe(raster("MonsterNestDisabled", disabledImage));
  expect(disabled?.getOpacity()).toBe(1);
  expect(dimmed?.getImage(1)).toBe(raster("RoadSign", art.images.get("RoadSign")));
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

test("a pin's raster draws the pixels its SVG draws, at whole and fractional pixel ratios", () => {
  const picture = ART.symbols.get("RoadSign")?.map;
  const svg = ART.images.get("RoadSign");
  if (picture === undefined || svg === undefined) throw new Error("no RoadSign art");
  const drawn = (pixelRatio: number, image: Icon) => {
    const target = document.createElement("div");
    target.style.cssText = "width:160px;height:160px;position:absolute;left:0;top:0";
    document.body.append(target);
    const map = new OlMap({
      target,
      pixelRatio,
      controls: [],
      interactions: [],
      layers: [
        new VectorLayer({
          source: new VectorSource({ features: [new Feature(new Point([3.3, -1.7]))] }),
          style: new OlStyle({ image }),
        }),
      ],
      view: new View({
        projection: new Projection({ code: "atlas:test", units: "m", extent: [-80, -80, 80, 80] }),
        center: [0, 0],
        resolution: 1,
      }),
    });
    map.renderSync();
    const canvas = target.querySelector("canvas");
    const pixels = canvas?.getContext("2d")?.getImageData(0, 0, canvas.width, canvas.height).data;
    map.setTarget(undefined);
    target.remove();
    return pixels;
  };
  for (const ratio of [1, 1.25, 1.5, 2]) {
    const svgPixels = drawn(ratio, pictureIcon(svg, picture));
    const rasterPixels = drawn(ratio, pinIcon(svg, picture, ratio));
    expect(svgPixels?.some((channel) => channel > 0)).toBe(true);
    expect(rasterPixels, `ratio ${ratio}`).toEqual(svgPixels);
  }
});
