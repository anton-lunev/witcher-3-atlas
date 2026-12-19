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
  expect(pin.getImage(2)).toBe(ring);
  expect(iconsOf(styles.pin("RoadSign", true)).map((icon) => icon?.getImage(2))).toEqual([
    glow?.image,
    ring,
  ]);
  expect(iconsOf(styles.cluster(3, "RoadSign", false))[0]?.getImage(2)).toBe(ring);
});

test("a found pin uses its disabled picture when available and falls back to the normal one", async () => {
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
  expect(dimmed instanceof Icon && dimmed.getSrc()).toBe(art.images.get("RoadSign")?.src);
});

test("found pins and clusters carry a tick, including pins with a level badge", () => {
  const styles = new PinStyles(ART, readMapTokens(document.documentElement), 1, () => "en");
  const level = { number: 2, direction: "up" } as const;
  const plain = iconsOf(styles.pin("RoadSign", false, false, level));
  const found = iconsOf(styles.pin("RoadSign", false, false, level, true));
  expect(found).toHaveLength(plain.length + 1);
  expect(plain).toHaveLength(2);
  expect(iconsOf(styles.cluster(3, "RoadSign", false, false, true))).toHaveLength(
    iconsOf(styles.cluster(3, "RoadSign", false)).length + 1,
  );
  expect(iconsOf(styles.cluster(3, undefined, false, false, true))).toHaveLength(
    iconsOf(styles.cluster(3, undefined, false)).length + 1,
  );
});
