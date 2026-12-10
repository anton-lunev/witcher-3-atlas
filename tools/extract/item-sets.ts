// The set bonuses of witcher gear (docs/data-sources.md, Item tooltip, Set bonuses), as the game's
// inventory tooltip writes them: `AddSetAttributes` in guiTooltipComponent.ws, and
// `CheckSetType`, `ItemSetTypeToItemSetBonus` and `GetSetBonusTooltipDescription` in
// playerWitcher.ws.
import type { ItemSet, ItemSetBonus } from "../../src/data/schema.ts";
import type { Game } from "./game.ts";
import type { AbilityAttribute } from "./loot.ts";
import { elementsUnder, parseXml } from "./xml.ts";

/** The ability files, the base game's and each add-on's; `abilities_plus` is the New Game+ copy. */
export const ABILITIES_FOLDER = /^(?:dlc\/[^/]+\/data\/)?gameplay\/abilities\/[^/]+\.xml$/;

/** `ITEMS_REQUIRED_FOR_MINOR_SET_BONUS` and `ITEMS_REQUIRED_FOR_MAJOR_SET_BONUS`, gameParams.ws. */
const MINOR_PIECES = 3;
const MAJOR_PIECES = 6;
/** `ITEM_SET_TAG_BONUS`: a piece without it is not upgraded far enough to give a bonus. */
const BONUS_PIECE_TAG = "SetBonusPiece";
const LOCKED_KEY = "tooltip_set_bonus_not_avilable_yet";

/**
 * One value a bonus text's `$S$` takes: an ability attribute's additive or multiplicative part,
 * less `offset`, times `scale`. `perPiece` values are multiplied by the pieces worn, which on a
 * map are none, so the game's "Current bonus" reads 0.
 */
interface BonusValue {
  readonly ability: string;
  readonly attribute: string;
  readonly part: "add" | "mult";
  readonly scale: number;
  readonly offset?: number;
  readonly perPiece?: true;
}

interface BonusRule {
  readonly key: string;
  readonly values: ReadonlyArray<BonusValue | "pieces">;
}

const value = (
  ability: string,
  attribute: string,
  part: "add" | "mult",
  scale = 1,
  more: Pick<BonusValue, "offset" | "perPiece"> = {},
): BonusValue => ({ ability, attribute, part, scale, ...more });

// By set tag, the minor and major bonus. The Viper set has none in the tooltip, and the vampire
// set only a minor one; the wolf set's keys are swapped in the script, as here.
const SETS: ReadonlyMap<string, readonly [BonusRule, BonusRule | undefined]> = new Map([
  [
    "LynxSet",
    [
      {
        key: "skill_desc_lynx_set_ability1",
        values: [
          value("LynxSetBonusEffect", "duration", "add"),
          value("LynxSetBonusEffect", "lynx_dmg_boost", "add", 100),
          value("LynxSetBonusEffect", "lynx_dmg_boost", "add", 100, { perPiece: true }),
        ],
      },
      {
        key: "skill_desc_lynx_set_ability2",
        values: [
          value("setBonusAbilityLynx_2", "lynx_2_dmg_boost", "add", 100),
          value("setBonusAbilityLynx_2", "lynx_2_adrenaline_cost", "add"),
        ],
      },
    ],
  ],
  [
    "GryphonSet",
    [
      {
        key: "skill_desc_gryphon_set_ability1",
        values: [value("GryphonSetBonusEffect", "duration", "add")],
      },
      {
        key: "skill_desc_gryphon_set_ability2",
        values: [
          value("GryphonSetBonusYrdenEffect", "trigger_scale", "add", 100, { offset: 1 }),
          value("GryphonSetBonusYrdenEffect", "staminaRegen", "mult", 100),
          value("GryphonSetBonusYrdenEffect", "spell_power", "mult", 100),
          value("GryphonSetBonusYrdenEffect", "gryphon_set_bns_dmg_reduction", "add", 100),
        ],
      },
    ],
  ],
  [
    "BearSet",
    [
      {
        key: "skill_desc_bear_set_ability1",
        values: [
          value("setBonusAbilityBear_1", "quen_reapply_chance", "mult", 100),
          value("setBonusAbilityBear_1", "quen_reapply_chance", "mult", 100, { perPiece: true }),
        ],
      },
      {
        key: "skill_desc_bear_set_ability2",
        values: [value("setBonusAbilityBear_2", "quen_dmg_boost", "mult", 100)],
      },
    ],
  ],
  [
    "WolfSet",
    [
      { key: "skill_desc_wolf_set_ability2", values: ["pieces"] },
      { key: "skill_desc_wolf_set_ability1", values: [] },
    ],
  ],
  [
    "RedWolfSet",
    [
      { key: "skill_desc_red_wolf_set_ability1", values: [] },
      {
        key: "skill_desc_red_wolf_set_ability2",
        values: [value("setBonusAbilityRedWolf_2", "amount", "add")],
      },
    ],
  ],
  [
    "VampireSet",
    [
      {
        key: "skill_desc_vampire_set_ability1",
        values: [
          value("setBonusAbilityVampire", "life_percent", "add"),
          value("setBonusAbilityVampire", "life_percent", "add", 1, { perPiece: true }),
        ],
      },
      undefined,
    ],
  ],
  [
    "NetflixSet",
    [
      { key: "skill_desc_netflix_set_ability1", values: [] },
      { key: "skill_desc_netflix_set_ability2", values: [] },
    ],
  ],
]);

const ABILITIES: ReadonlySet<string> = new Set(
  [...SETS.values()].flatMap((rules) =>
    rules.flatMap((rule) =>
      (rule?.values ?? []).flatMap((each) => (each === "pieces" ? [] : [each.ability])),
    ),
  ),
);

export type SetAbilities = ReadonlyMap<string, ReadonlyArray<AbilityAttribute>>;

/** The attributes of the abilities the bonus texts read, from the ability files; a later file wins. */
export function readSetAbilities(game: Game): SetAbilities {
  const abilities = new Map<string, ReadonlyArray<AbilityAttribute>>();
  const files = game
    .list(".xml")
    .filter((resource) => ABILITIES_FOLDER.test(resource.entry.path))
    .toSorted(
      (a, b) =>
        Number(a.entry.path.startsWith("dlc/")) - Number(b.entry.path.startsWith("dlc/")) ||
        (a.entry.path < b.entry.path ? -1 : a.entry.path > b.entry.path ? 1 : 0),
    );
  for (const { entry } of files) {
    const bytes = game.read(entry.path);
    // Most ability files name none of these, so most are never parsed.
    const text = Buffer.from(bytes).toString("latin1");
    if (![...ABILITIES].some((name) => text.includes(name))) continue;
    for (const ability of elementsUnder(parseXml(bytes, entry.path), "abilities", "ability")) {
      const name = ability.attributes.get("name") ?? "";
      if (!ABILITIES.has(name)) continue;
      abilities.set(
        name,
        ability.children.flatMap((child) => {
          const min = Number(child.attributes.get("min") ?? Number.NaN);
          if (!Number.isFinite(min)) return [];
          return [{ name: child.name, type: child.attributes.get("type") ?? "", min, max: min }];
        }),
      );
    }
  }
  return abilities;
}

// `SAbilityAttributeValue`: an attribute of type `mult` is the multiplicative part, `add` the additive.
const partOf = (
  abilities: SetAbilities,
  { ability, attribute, part }: BonusValue,
): number | undefined =>
  abilities.get(ability)?.find((each) => each.name === attribute && each.type === part)?.min;

const round = (value: number): number => Math.round(value * 1000) / 1000;

/**
 * The set bonuses of an item with `tags`, or `undefined` for an item of no set or of the Viper set.
 * `stringIdOf` gives a key's string ID; a bonus whose text the table lacks, or a value whose attribute
 * the ability files lack, leaves the bonus out.
 */
export function itemSet(
  tags: ReadonlyArray<string>,
  abilities: SetAbilities,
  stringIdOf: (key: string) => ItemSetBonus["textStringId"] | undefined,
): ItemSet | undefined {
  const rules = tags.map((tag) => SETS.get(tag)).find((each) => each !== undefined);
  if (rules === undefined) return undefined;
  const bonuses = rules.flatMap((rule, index): ReadonlyArray<ItemSetBonus> => {
    if (rule === undefined) return [];
    const textStringId = stringIdOf(rule.key);
    const params = rule.values.map((each) => {
      if (each === "pieces") return 0;
      const part = partOf(abilities, each);
      if (part === undefined) return undefined;
      return each.perPiece === true ? 0 : round((part - (each.offset ?? 0)) * each.scale);
    });
    if (textStringId === undefined || params.some((param) => param === undefined)) return [];
    return [
      {
        pieces: index === 0 ? MINOR_PIECES : MAJOR_PIECES,
        textStringId,
        params: params.filter((param) => param !== undefined),
      },
    ];
  });
  const locked = tags.includes(BONUS_PIECE_TAG) ? undefined : stringIdOf(LOCKED_KEY);
  return { bonuses, ...(locked === undefined ? {} : { lockedStringId: locked }) };
}
