import { Schema } from "effect";
import { SearchFile, StringsFile } from "../../src/data/schema.ts";
import type { GearFacts } from "../../src/data/gear.ts";
import { SAVE_FILES } from "../saves/save-fixture.ts";

const SEARCH = "/data/search.2222222222222222.json";
const STRINGS = "/data/strings/en.cccccccccccccccc.json";
const file = Schema.decodeUnknownSync(SearchFile)(SAVE_FILES[SEARCH]);
const strings = Schema.decodeUnknownSync(StringsFile)(SAVE_FILES[STRINGS]);
const sword = file.items.find((item) => item.nameStringId === "9000702")!;
const fixed = (min: number, max = min): GearFacts => ({
  stat: "SlashingDamage",
  fixed: { min, max },
});

export function gearFiles(equipped = fixed(231), extra = 0) {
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
      item === sword ? { ...item, category: "steelsword", gear: equipped } : item,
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
      gear: fixed([247, 239, 223, 215, 207][i] ?? 217),
    })),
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
    [SEARCH]: { ...file, items },
    [STRINGS]: {
      ...strings,
      strings: {
        ...strings.strings,
        ...Object.fromEntries(blades.map((name, i) => [String(9100000 + i), name])),
        "9200000": "Moonlight",
        "9200001": "Scout's Jacket",
        "9200002": "Random diagram",
      },
    },
  };
}
