import { join } from "node:path";
import { expect, test } from "vitest";
import { ITEM_DETAIL_SHARDS, itemShard } from "../../src/data/item-details.ts";
import { addOnIcons, iconEntry } from "../../tools/extract/item-icons.ts";
import type { ItemDraft } from "../../tools/extract/loot.ts";
import { mayBelongToQuest } from "../../tools/extract/quest-items.ts";
import { openTextureCache } from "../../tools/extract/textures.ts";
import { drawRects } from "../../tools/fixtures/draw.ts";
import { writeTextureCache } from "../../tools/fixtures/write-texture-cache.ts";
import { extractItems } from "./fixture-atlas.ts";
import { decodeWebp, save } from "./helpers.ts";

const { out, data, loot, detail } = await extractItems();
const item = (id: string) => loot.items.find((each) => each.id === id);

test("the loot file lists saved abilities, the magic and masterwork rolls too, including known ones with no visible stats", () => {
  const abilities = new Map(loot.abilities);
  expect(abilities.get("autogen_fixed_armor_base")).toEqual([
    { attribute: "armor", nameStringId: "9000723", base: { min: 25, max: 25 } },
  ]);
  expect(abilities.get("quality_magical_armor")).toEqual([]);
  expect([...abilities.keys()]).toEqual([
    "FixtureBeastOil_1",
    "FixtureBeastOil_2",
    "FixtureVampireOil_1",
    "MA_fixture",
    "autogen_armor_armor",
    "autogen_armor_base",
    "autogen_fixed_armor_armor",
    "autogen_fixed_armor_base",
    "fixture_repair_bonus",
    "fixture_sword_upgrade _Stats",
    "quality_magical_armor",
    "quality_masterwork_armor",
  ]);
});

test("the loot file lists what the scripts add to one copy: by name, by a game parameter, and the oil's tag", () => {
  const abilities = new Map(loot.abilities);
  expect(abilities.get("fixture_sword_upgrade _Stats")).toEqual([
    { attribute: "SlashingDamage", nameStringId: "9000711", base: { min: 7, max: 7 } },
  ]);
  expect(abilities.get("fixture_repair_bonus")).toEqual([]);
  expect(abilities.get("FixtureBeastOil_1")).toEqual([]);
  expect(abilities.has("fixture_sword_stats")).toBe(false);
});

test("an item's icon is its icon_path texture as WebP; two items with one texture share the file", async () => {
  const sword = item("Fixture Sword")?.icon ?? "";
  expect(sword).toMatch(/^data\/items\/fixture_sword_64x128\.[0-9a-f]{16}\.webp$/);
  const picture = await decodeWebp(join(out, sword));
  expect([picture.width, picture.height]).toEqual([64, 128]);
  // The blade's middle is white and the corner clear, within lossy WebP's error.
  const at = (x: number, y: number) => [
    ...picture.rgba.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4),
  ];
  expect(at(32, 50).every((channel) => channel > 230)).toBe(true);
  expect(at(0, 0)[3]).toBe(0);
  expect(item("Fixture Bread")?.icon).toMatch(/^data\/items\/fixture_loaf_64x64\./);
  expect(item("Fixture Wine")?.icon).toBe(item("Fixture Bread")?.icon);
});

test("a base-game item finds its BC2 icon in an add-on's folder; a missing texture is unresolved", async () => {
  const map = item("Fixture Map")?.icon ?? "";
  expect(map).toMatch(/^data\/items\/fixture_map_64x64\.[0-9a-f]{16}\.webp$/);
  const picture = await decodeWebp(join(out, map));
  // The stripe across the map is blue at 136 of 255 alpha.
  const stripe = [...picture.rgba.subarray((22 * 64 + 32) * 4, (22 * 64 + 32) * 4 + 4)];
  expect(Math.abs(stripe[3]! - 136)).toBeLessThan(4);
  expect(item("Fixture Coin")?.icon).toBeUndefined();
  expect(data.coverage.unresolved.filter((row) => row.kind === "item-icon")).toEqual([
    { kind: "item-icon", reference: "Fixture Coin", reason: "fixme is not in the texture cache" },
  ]);
});

test("the icon is looked up in the base game, then the defining add-on's folder, then any add-on's", () => {
  const pixels = drawRects(4, 4, [255, 0, 0, 255], []);
  const icon = (path: string) => ({ path, width: 4, height: 4, format: 8, rgba: pixels });
  const textures = openTextureCache(
    save(
      writeTextureCache([
        icon("gameplay/gui_new/icons/base.png"),
        icon("dlc/bob/data/gameplay/gui_new/icons/own.png"),
        icon("dlc/bob/data/gameplay/gui_new/icons/shared.png"),
        icon("dlc/ep1/data/gameplay/gui_new/icons/shared.png"),
        icon("dlc/ep1/data/gameplay/gui_new/icons/own.png"),
      ]),
    ),
  );
  const addOns = addOnIcons(textures);
  const find = (icon: string, folder: string) =>
    iconEntry(
      textures,
      { icon, folder, descriptionKey: undefined, price: undefined, tags: [], abilities: [] },
      addOns,
    )?.path;
  expect(find("icons\\Base.png", "")).toBe("gameplay/gui_new/icons/base.png");
  expect(find("icons/own.png", "dlc/ep1/data/")).toBe(
    "dlc/ep1/data/gameplay/gui_new/icons/own.png",
  );
  // Any add-on's folder: the first in path order.
  expect(find("icons/shared.png", "")).toBe("dlc/bob/data/gameplay/gui_new/icons/shared.png");
  expect(find("icons/none.png", "")).toBeUndefined();
  textures.close();
});

test("a weapon's tooltip sums its base abilities into stats the string table names, with level, weight and price", () => {
  // The level its damage stands for at each end of the roll, less one for a relic.
  expect(detail("Fixture Sword")).toEqual({
    id: "Fixture Sword",
    category: "steelsword",
    setTag: "BearSet",
    typeStringId: "9000715",
    level: 10,
    levelMax: 11,
    weight: 3.5,
    price: 120,
    stats: [
      { attribute: "SlashingDamage", nameStringId: "9000711", min: 113, max: 120 },
      {
        attribute: "critical_hit_chance",
        nameStringId: "9000712",
        min: 0.05,
        max: 0.05,
        percent: true,
      },
    ],
    set: detail("Fixture Sword")?.set,
  });
  expect(detail("Fixture Bread")).toEqual({
    id: "Fixture Bread",
    category: "misc",
    descriptionStringId: "9000710",
    price: 5,
    stats: [],
  });
  expect(loot.labels).toEqual({
    requiredLevel: "9000714",
    weight: "9000713",
    rarity: [{ quality: 4, nameStringId: "9000717" }],
  });
});

test("a level-drawn armour shows its armour and level across the range; one the player's level sets shows neither", () => {
  // Levels 30 to 34 of the autogen abilities: 25 + 5 per level.
  expect(detail("Fixture Armor")).toEqual({
    id: "Fixture Armor",
    category: "armor",
    level: 30,
    levelMax: 34,
    scaling: { where: "merchants", attribute: "armor", nameStringId: "9000723" },
    statParts: [],
    stats: [{ attribute: "armor", nameStringId: "9000723", min: 175, max: 195 }],
  });
  expect(detail("Fixture Gloves")).toEqual({
    id: "Fixture Gloves",
    category: "gloves",
    scaling: { where: "everywhere", attribute: "armor", nameStringId: "9000723" },
    statParts: [],
    stats: [],
  });
});

test("a bear set piece names both bonuses with the values of the ability files, and that it is not upgraded", () => {
  // 5 % per piece and none worn; the major bonus is quen_dmg_boost's 2.0 as 200 %.
  expect(detail("Fixture Sword")?.set).toEqual({
    bonuses: [
      { pieces: 3, textStringId: "9000719", params: [5, 0] },
      { pieces: 6, textStringId: "9000720", params: [200] },
    ],
    lockedStringId: "9000721",
  });
});

test("a diagram's tooltip names what it crafts, with its facts and icon, and the ingredients", () => {
  expect(detail("Fixture Sword schematic")?.craft).toEqual({
    kind: "Schematic",
    crafted: {
      item: "Fixture Sword",
      nameStringId: "9000702",
      icon: item("Fixture Sword")?.icon,
      quality: 4,
      quantity: 1,
      facts: {
        category: "steelsword",
        setTag: "BearSet",
        typeStringId: "9000715",
        level: 10,
        levelMax: 11,
        weight: 3.5,
        price: 120,
        stats: detail("Fixture Sword")?.stats,
        set: detail("Fixture Sword")?.set,
      },
    },
    ingredients: [
      { item: "Fixture Bolt", nameStringId: "9000707", quantity: 2 },
      { item: "Fixture Coin", nameStringId: "9000704", quantity: 1 },
    ],
  });
});

test("every shown item has a tooltip in the shard its ID picks", () => {
  expect(loot.details).toHaveLength(ITEM_DETAIL_SHARDS);
  for (const each of loot.items.filter((entry) => entry.nameStringId !== undefined)) {
    expect(detail(each.id), each.id).toBeDefined();
  }
  // FNV-1a 32 of the ID, so the extractor and the page agree.
  expect(itemShard("", 32)).toBe(0x811c9dc5 % 32);
});

test("a quest item gets the one quest that checks it; one two quests check gets none", () => {
  expect(item("Fixture Seal")?.questId).toBe("A0000000-00000000-00000000-00000001");
  expect(item("Fixture Map")?.quest).toBe(true);
  expect(item("Fixture Map")?.questId).toBeUndefined();
  expect(loot.quests).toEqual([
    { id: "A0000000-00000000-00000000-00000001", titleStringId: "9000400" },
  ]);
});

test("an item may belong to a quest by its Quest tag, or by a quest code in its name or a tag", () => {
  const draft = (name: string, quest: boolean, tags: ReadonlyArray<string> = []): ItemDraft => ({
    name,
    category: "misc",
    nameKey: undefined,
    quality: undefined,
    quest,
    definition: {
      icon: undefined,
      folder: "",
      descriptionKey: undefined,
      price: undefined,
      tags,
      abilities: [],
    },
  });
  expect(
    [
      draft("Fixture Seal", true),
      draft("th1010_pants_note", false),
      draft("Fixture Note", false, ["ReadableItem", "q103_letter"]),
      draft("Fixture Sword", false, ["Weapon"]),
    ].map(mayBelongToQuest),
  ).toEqual([true, true, true, false]);
});
