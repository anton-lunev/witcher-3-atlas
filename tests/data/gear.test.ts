import { expect, test } from "vitest";
import {
  gearAt,
  type GearFacts,
  requiredLevel,
  shownMain,
  weaponHit,
} from "../../src/data/gear.ts";

const point = (value: number) => ({ min: value, max: value });

test("each armor slot floors its own level and the sabre reductions stack after quality", () => {
  for (const piece of ["boots", "pants", "gloves"] as const) {
    const fixed = point(piece === "gloves" ? 50 : 54);
    expect(gearAt({ stat: "armor", piece, fixed }, 5, 24, "found")?.required).toEqual(point(22));
  }
  expect(requiredLevel("steelsword", "", 4, ["OlgierdSabre", "EP1"], 231)).toBe(20);
});

test("fixed chest armor keeps its level regardless of the player's", () => {
  // (135 − 25) / 5 − 1 for a relic.
  for (const level of [1, 100])
    expect(gearAt({ stat: "armor", fixed: point(135) }, 4, level, "found")).toEqual({
      stat: point(135),
      required: point(21),
    });
});

test("range clamps before adding the rarity bonus, except at a merchant", () => {
  const facts: GearFacts = {
    stat: "SlashingDamage",
    autogen: {
      where: "range",
      levelMin: 10,
      levelMax: 20,
      levelBonus: 1,
      base: point(31),
      perLevel: point(8),
    },
  };
  // 31 + 8 × (clamped level + 1). The seven damage terms give ceil((damage − 31) / 8) − 1.
  for (const [level, damage, required] of [
    [5, 119, 10],
    [15, 159, 15],
    [30, 199, 20],
  ] as const)
    expect(gearAt(facts, 4, level, "crafted")).toEqual({
      stat: point(damage),
      required: point(required),
    });
  expect(gearAt(facts, 4, 30, "sold")).toEqual({
    stat: { min: 271, max: 287 },
    required: { min: 29, max: 31 },
  });
});

test("a Witcher silver sword generated at 24 requires 22", () => {
  // 95 + 10 × 24 = 335. Six damage terms give ceil((335 − 95) / 10) − 2.
  expect(
    gearAt(
      {
        stat: "SilverDamage",
        autogen: { where: "everywhere", levelBonus: 0, base: point(95), perLevel: point(10) },
      },
      5,
      24,
      "found",
    ),
  ).toEqual({ stat: point(335), required: point(22) });
});

test("merchant scaling leaves a found copy fixed", () => {
  const facts: GearFacts = {
    stat: "armor",
    fixed: point(135),
    autogen: { where: "merchants", levelBonus: 0, base: point(25), perLevel: point(5) },
  };
  // 25 + 5 × (24 to 26) = 145 to 155.
  expect(gearAt(facts, 3, 24, "sold")).toEqual({
    stat: { min: 145, max: 155 },
    required: { min: 24, max: 26 },
  });
  expect(gearAt(facts, 3, 24, "found")).toEqual({ stat: point(135), required: point(22) });
  expect(gearAt(facts, 3, 100, "sold")).toEqual({ stat: point(525), required: point(100) });
});

// The tooltip's Flash: Math.round(v − v × 0.1) and Math.round(v + v × 0.1), halves up.
test("a sword's damage spans the game's ±10 %, rounded at each end", () => {
  expect(weaponHit(375)).toEqual({ min: 338, max: 413 });
  expect(weaponHit(350)).toEqual({ min: 315, max: 385 });
  expect(weaponHit(199)).toEqual({ min: 179, max: 219 });
  expect(weaponHit(5)).toEqual({ min: 5, max: 6 });
  expect(weaponHit(4)).toEqual(point(4));
});

test("main stats compare rounded as the game's, a crossbow's power as it is", () => {
  expect(shownMain("silversword", { min: 308.5, max: 309.4 })).toEqual(point(309));
  expect(shownMain("silversword", point(308.499999))).toEqual(point(309));
  expect(shownMain("armor", { min: 95.5, max: 95.5 })).toEqual(point(96));
  expect(shownMain("crossbow", point(1.25))).toEqual(point(1.25));
});
