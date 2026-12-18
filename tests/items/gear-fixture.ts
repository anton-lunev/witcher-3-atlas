import { Schema } from "effect";
import { LootFile, SaveInventory, SearchFile, StringsFile } from "../../src/data/schema.ts";
import type { GearFacts } from "../../src/data/gear.ts";
import { LOOT_REQUEST } from "../agent/fixture.ts";
import { SAVE_FILES, saveSource, snapshot, storeSave } from "../saves/save-fixture.ts";

const DETAILS = "data/items/details-0.0000000000000000.json";
const loot = Schema.decodeUnknownSync(LootFile)(SAVE_FILES[LOOT_REQUEST]);
const damage = { attribute: "SlashingDamage", nameStringId: "9300000" };
const chance = { attribute: "crit_chance", nameStringId: "9300007", percent: true };
const armor = { attribute: "armor", nameStringId: "9300001" };
const point = (value: number) => ({ min: value, max: value });

export const compareSave = (unknown = false, steps = 21, seed?: number) =>
  storeSave(
    saveSource({
      snapshot: {
        ...snapshot,
        player: { ...snapshot.player!, level: 24 },
        inventory: Schema.decodeSync(SaveInventory)({
          ...snapshot.inventory!,
          equipped: [
            {
              item: "fixture_sword",
              slot: "steelSword",
              ...(seed === undefined ? {} : { seed }),
              abilities: [
                [unknown ? "missing" : "autogen_steel_base", 1],
                ["autogen_steel_dmg", steps],
              ],
            },
            { item: "fixture_bow", slot: "rangedWeapon", abilities: [] },
            { item: "fixture_silver", slot: "silverSword", abilities: [] },
            { item: "fixture_armor", slot: "armor", abilities: [] },
          ],
        }),
      },
    }),
  );

export const generated = {
  stat: "SlashingDamage",
  autogen: { where: "everywhere", base: point(31), perLevel: point(8), levelBonus: 0 },
} as const;

const SEARCH = "/data/search.2222222222222222.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const file = Schema.decodeUnknownSync(SearchFile)(SAVE_FILES[SEARCH]);
const strings = Schema.decodeUnknownSync(StringsFile)(SAVE_FILES[STRINGS]);
const sword = file.items.find((item) => item.nameStringId === "9000702")!;
const fixed = (min: number, max = min): GearFacts => ({
  stat: "SlashingDamage",
  fixed: { min, max },
});

export function gearFiles(
  equipped = fixed(231),
  extra = 0,
  source: "found" | "sold" | "both" = "found",
) {
  const blades = [
    "Sentinel",
    "North Wind",
    "Falcon",
    "River Guard",
    "Old Sword",
    ...Array.from({ length: extra }, (_, i) => `Sword ${i + 1}`),
  ];
  const items = [
    ...file.items.map((item) =>
      item === sword
        ? {
            ...item,
            category: "steelsword",
            gear: equipped,
            found: source === "sold" ? [] : item.found,
            sold: source === "found" ? [] : [file.spots.findIndex((s) => s._tag === "Merchant")],
          }
        : item,
    ),
    {
      ...sword,
      nameStringId: "9200002",
      category: "crafting_schematic",
      found: [],
      sold: [],
      mayHold: sword.found,
    },
    ...blades.map((blade, i) => ({
      ...sword,
      ...(blade === "North Wind" ? { crafted: [file.items.length] } : {}),
      nameStringId: String(9100000 + i),
      category: "steelsword",
      gear: blade === "Falcon" ? fixed(223, 248) : fixed([247, 239, 223, 215, 207][i] ?? 217),
    })),
    {
      ...sword,
      nameStringId: "9300006",
      category: "crossbow",
      quality: 5,
      gear: { stat: "attack_power", fixed: point(2.25) },
    },
    {
      ...sword,
      nameStringId: "9200000",
      category: "silversword",
      gear: { stat: "SilverDamage", fixed: { min: 312, max: 340 } },
    },
    {
      ...sword,
      nameStringId: "9200001",
      category: "armor",
      quality: 3,
      gear: { stat: "armor", class: "light", fixed: { min: 135, max: 135 } },
    },
  ];
  return {
    ...SAVE_FILES,
    [LOOT_REQUEST]: {
      ...loot,
      items: [
        ...loot.items.map((item) =>
          item.id === "fixture_sword" ? { ...item, category: "steelsword" } : item,
        ),
        { id: "fixture_bow", nameStringId: "9300004", category: "crossbow", quest: false },
        { id: "fixture_silver", nameStringId: "9300002", category: "silversword", quest: false },
        { id: "sentinel_low", nameStringId: "9100000", category: "steelsword", quest: false },
        {
          id: "sentinel",
          quality: 4,
          nameStringId: "9100000",
          category: "steelsword",
          quest: false,
        },
      ],
      details: [DETAILS],
      abilities: [
        ["autogen_fixed_steel_base", [{ ...damage, base: point(31) }]],
        ["autogen_fixed_steel_dmg", [{ ...damage, base: point(8) }]],
        ["autogen_steel_base", [{ ...damage, base: point(31) }]],
        ["autogen_steel_dmg", [{ ...damage, base: point(8) }]],
      ],
    },
    [`/${DETAILS}`]: {
      items: [
        {
          id: "fixture_sword",
          category: "steelsword",
          ...(equipped.autogen
            ? {
                scaling: {
                  ...damage,
                  where: equipped.autogen.where === "range" ? "merchants" : "everywhere",
                },
                statParts: [],
              }
            : {}),
          typeStringId: "9300011",
          stats: [
            ...(equipped.fixed ? [{ ...damage, ...equipped.fixed }] : []),
            { ...chance, ...point(0.08) },
            { attribute: "focus_gain", nameStringId: "9300008", percent: true, ...point(0.05) },
          ],
        },
        {
          id: "fixture_silver",
          category: "silversword",
          stats: [{ attribute: "SilverDamage", nameStringId: "9300003", ...point(292) }],
        },
        {
          id: "fixture_bow",
          category: "crossbow",
          stats: [],
          statParts: [{ attribute: "attack_power", nameStringId: "9300005", mult: point(2) }],
        },
        { id: "fixture_armor", category: "armor", stats: [{ ...armor, ...point(147) }] },
        { id: "sentinel_low", category: "steelsword", stats: [{ ...damage, ...point(111) }] },
        {
          id: "sentinel",
          category: "steelsword",
          typeStringId: "9300011",
          stats: [
            { ...damage, ...point(247) },
            { ...chance, ...point(0.06) },
            { attribute: "burn_chance", nameStringId: "9300009", percent: true, ...point(0.12) },
          ],
          set: { bonuses: [{ pieces: 3, textStringId: "9300010", params: [10] }] },
        },
      ],
    },
    [SEARCH]: { ...file, items },
    [STRINGS]: {
      ...strings,
      strings: {
        ...strings.strings,
        ...Object.fromEntries(blades.map((name, i) => [String(9100000 + i), name])),
        "9200000": "Moonlight",
        "9200001": "Scout's Jacket",
        "9200002": "Random diagram",
        "9300000": "Slashing damage",
        "9300001": "Armor",
        "9300002": "Silver Blade",
        "9300003": "Silver damage",
        "9300004": "Hunter's Crossbow",
        "9300005": "Attack power",
        "9300006": "School Crossbow",
        "9300007": "Critical hit chance",
        "9300008": "Adrenaline gain",
        "9300009": "Chance to cause burning",
        "9300010": "Sign intensity increases by $S$%.",
        "9300011": "Steel sword",
      },
    },
  };
}
