import { Icon, type Style } from "ol/style";
import { expect, test } from "vitest";
import { PinStyles } from "../../src/map/symbols.ts";
import { readMapTokens } from "../../src/map/tokens.ts";
import "../../src/index.css";
import { pinArtSet } from "../browser.ts";

const ART = await pinArtSet(["RoadSign"], [300, 300]);

/** The Icon of a style, or of each style of an array. */
const iconsOf = (style: Style | ReadonlyArray<Style>) =>
  (Array.isArray(style) ? style : [style]).map((each: Style) => each.getImage());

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
