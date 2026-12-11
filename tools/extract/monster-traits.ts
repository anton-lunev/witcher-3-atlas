// A monster template's traits: health type, resistances by level, the effects it is immune to,
// flight, regeneration, oil category and the trophies and mutagens it carries (docs/data-sources.md,
// Monster traits).
import { Order, Schema } from "effect";
import {
  type BestiaryEntry,
  EffectKind,
  HealthType,
  ItemId,
  type ResistanceType,
  type SpawnResistance,
  type StringId,
  type TraitLabels,
} from "../../src/data/schema.ts";
import type { Abilities } from "./abilities.ts";
import type { Game } from "./game.ts";
import { lootableItem } from "./inventories.ts";
import type { LootIndex } from "./loot.ts";
import { functionBody, readScript } from "./script-lists.ts";

export const EFFECT_SCRIPT = "game/gameplay/effects/effectTypes.ws";
export const TYPES_SCRIPT = "game/types.ws";
const CATEGORY_FUNCTION = "MonsterCategoryToAttackPowerBonus";

// The localisation keys of the game's names for the traits; Will and some effects have none.
const RESISTANCE_KEYS: ReadonlyArray<readonly [ResistanceType, string]> = [
  ["Physical", "attribute_name_physical_resistance_perc"],
  ["Slashing", "attribute_name_slashing_resistance_perc"],
  ["Piercing", "attribute_name_piercing_resistance_perc"],
  ["Bludgeoning", "attribute_name_bludgeoning_resistance_perc"],
  ["Rending", "attribute_name_rending_resistance_perc"],
  ["Elemental", "attribute_name_elemental_resistance_perc"],
  ["Fire", "attribute_name_fire_resistance"],
  ["Frost", "attribute_name_frost_resistance"],
  ["Poison", "attribute_name_poison_resistance_perc"],
  ["Bleeding", "attribute_name_bleeding_resistance_perc"],
  ["Burning", "attribute_name_burning_resistance_perc"],
  ["Force", "attribute_name_force_resistance"],
  ["Shock", "attribute_name_shock_resistance"],
];
const EFFECT_KEYS: ReadonlyArray<readonly [EffectKind, string]> = [
  ["Knockdown", "effect_knockdown"],
  ["HeavyKnockdown", "attribute_name_heavyknockdown"],
  ["Stagger", "effect_stagger"],
  ["Burning", "effect_burning"],
  ["Poison", "effect_poison"],
  ["Bleeding", "effect_bleeding"],
  ["Confusion", "effect_confusion"],
  ["Hypnotized", "effect_hypnotized"],
  ["Blindness", "effect_blindness"],
  ["Paralyzed", "effect_paralyzed"],
  ["Immobilized", "effect_immobilized"],
];
const HEALTH_KEYS: ReadonlyArray<readonly [HealthType, string]> = [
  ["Vitality", "attribute_name_vitality"],
  ["Essence", "attribute_name_essence"],
];

// The traits' names the string table holds, through `useKey`.
export function traitLabels(useKey: (key: string) => StringId | undefined): TraitLabels {
  const found = <K>(keys: ReadonlyArray<readonly [K, string]>) =>
    keys.flatMap(([name, key]) => {
      const nameStringId = useKey(key);
      return nameStringId === undefined ? [] : [{ name, nameStringId }];
    });
  return {
    resistances: found(RESISTANCE_KEYS).map(({ name, nameStringId }) => ({
      type: name,
      nameStringId,
    })),
    effects: found(EFFECT_KEYS).map(({ name, nameStringId }) => ({ effect: name, nameStringId })),
    health: found(HEALTH_KEYS).map(({ name, nameStringId }) => ({ type: name, nameStringId })),
  };
}

// `GetResistForDamage` (damageManagerTypes.ws) reads `<stem>_resistance_perc`.
export const RESISTANCE_ATTRIBUTES: ReadonlyArray<readonly [ResistanceType, string]> = [
  ["Physical", "physical_resistance_perc"],
  ["Slashing", "slashing_resistance_perc"],
  ["Piercing", "piercing_resistance_perc"],
  ["Bludgeoning", "bludgeoning_resistance_perc"],
  ["Rending", "rending_resistance_perc"],
  ["Elemental", "elemental_resistance_perc"],
  ["Fire", "fire_resistance_perc"],
  ["Frost", "frost_resistance_perc"],
  ["Poison", "poison_resistance_perc"],
  ["Bleeding", "bleeding_resistance_perc"],
  ["Burning", "burning_resistance_perc"],
  ["Force", "force_resistance_perc"],
  ["Shock", "shock_resistance_perc"],
  ["Will", "will_resistance_perc"],
];

// `AddLevelBonuses` (npc.ws) and their names in gameParams.ws.
export const NPC_LEVEL_BONUS = "NPCLevelBonus";
export const MONSTER_LEVEL_BONUS = "MonsterLevelBonus";
// The `CAIProfile` tree node a flying monster fights with; `CAIMonsterSpawnFlying` only lands.
export const FLYING_COMBAT = "CAIFlyingMonsterCombat";
// The regeneration of each health type; `FilterAutoBuff` (effectManager.ws) starts the matching
// auto effect whenever the attribute is set.
const REGENERATION: Readonly<Record<HealthType, string>> = {
  Vitality: "vitalityRegen",
  Essence: "essenceRegen",
};
const TROPHY_CATEGORY = "trophy";
const MUTAGEN_TAG = "MutagenIngredient";
// `MinF(1, …)` in abilityManager.ws; values kept to 0.1 %.
const RESISTANCE_CAP = 1;
const ROUND = 1000;

const isEffectKind = Schema.is(EffectKind);
const HEALTH_TYPES: ReadonlyArray<HealthType> = HealthType.literals;
const decodeItemId = Schema.decodeSync(ItemId);

// What a template stores for the traits, read with its other facts (`readTemplateFacts`).
export interface TraitInputs {
  readonly abilities: ReadonlySet<string>;
  readonly immunities: ReadonlyArray<number>;
  readonly flies: boolean;
  readonly group: boolean;
  readonly category: number | undefined;
  // Items its inventory always holds.
  readonly carried: ReadonlyArray<string>;
}

export interface MonsterTraits {
  readonly healthType: HealthType;
  // At the template's own level: `_base` templates and props have none.
  readonly health: number;
  readonly flies: boolean;
  readonly regenerates: boolean;
  readonly immunities: ReadonlyArray<EffectKind>;
  // The attack power attribute the category's oil raises, such as `vsBeast_attack_power`.
  readonly oilBonus: string | undefined;
  readonly carried: ReadonlyArray<string>;
  // Nonzero resistances after `bonuses` level bonuses; with `undefined`, only those no bonus changes.
  readonly resistances: (bonuses: number | undefined) => ReadonlyArray<SpawnResistance>;
  // The resistance types a level bonus changes.
  readonly levelled: ReadonlySet<ResistanceType>;
}

// The resistance types in the order the schema lists them.
export const RESISTANCE_ORDER: ReadonlyArray<ResistanceType> = RESISTANCE_ATTRIBUTES.map(
  ([type]) => type,
);

const BASE_TEMPLATE = /_base\.w2ent$/;
// A template a player can meet: not a `_base` one other templates include, and with health.
export const isLiveTemplate = (path: string, traits: Pick<MonsterTraits, "health">): boolean =>
  !BASE_TEMPLATE.test(path) && traits.health > 1;

export interface TraitRules {
  // `EEffectType` names without `EET_`, by stored index.
  readonly effects: ReadonlyArray<string>;
  // `MonsterCategoryToAttackPowerBonus`, by `EMonsterCategory` index.
  readonly oilBonus: (category: number) => string | undefined;
}

const enumNames = (source: string | undefined, name: string): ReadonlyArray<string> => {
  const body =
    source === undefined
      ? undefined
      : new RegExp(String.raw`\benum\s+${name}\s*\{([^}]*)\}`).exec(source)?.[1];
  return (body ?? "")
    .replace(/\/\/.*$/gm, "")
    .split(",")
    .map((each) => each.trim())
    .filter((each) => each !== "");
};

export function readTraitRules(game: Pick<Game, "root">): TraitRules {
  const effects = enumNames(readScript(game, EFFECT_SCRIPT), "EEffectType").map((each) =>
    each.replace(/^EET_/, ""),
  );
  const types = readScript(game, TYPES_SCRIPT);
  const categories = enumNames(types, "EMonsterCategory");
  const body = types === undefined ? undefined : functionBody(types, CATEGORY_FUNCTION);
  const bonus = new Map(
    [...(body ?? "").matchAll(/case\s+(\w+)\s*:\s*return\s+'(\w+)'/g)].flatMap(([, value, name]) =>
      value === undefined || name === undefined ? [] : [[value, name] as const],
    ),
  );
  return {
    effects,
    oilBonus: (category) => {
      const name = categories[category];
      return name === undefined ? undefined : bonus.get(name);
    },
  };
}

const round = (value: number) => Math.round(value * ROUND) / ROUND;

export function createTraits(
  abilities: Abilities,
  rules: TraitRules,
): (inputs: TraitInputs, ownBonuses: number) => MonsterTraits {
  const bonusChanges = new Set(
    [NPC_LEVEL_BONUS, MONSTER_LEVEL_BONUS].flatMap((bonus) => [...abilities.sums(bonus).keys()]),
  );
  const levelled = new Set(
    RESISTANCE_ATTRIBUTES.flatMap(([type, attribute]) =>
      bonusChanges.has(attribute) ? [type] : [],
    ),
  );
  return (inputs, ownBonuses) => {
    const own = [...inputs.abilities].map((ability) => [ability, 1] as const);
    const value = (attribute: string, extra: ReadonlyArray<readonly [string, number]> = []) =>
      abilities.value([...own, ...extra], attribute);
    const vitality = value("vitality");
    const healthType: HealthType = vitality > 0 ? "Vitality" : "Essence";
    const armoured = value("armor") > 0;
    // A vitality NPC gains `NPCLevelBonus`; an essence monster the one of its group and armour.
    const bonus =
      healthType === "Vitality"
        ? NPC_LEVEL_BONUS
        : `${MONSTER_LEVEL_BONUS}${inputs.group ? "Group" : ""}${armoured ? "Armored" : ""}`;
    return {
      healthType,
      // Some monsters store 1 and gain their health from the level bonus.
      health: value(healthType.toLowerCase(), ownBonuses === 0 ? [] : [[bonus, ownBonuses]]),
      flies: inputs.flies,
      regenerates: value(REGENERATION[healthType]) > 0,
      // The player's own buffs (`WellFed`, the shrines) in the list never fire on a monster.
      immunities: [
        ...new Set(
          inputs.immunities.flatMap((index) => {
            const name = rules.effects[index];
            return name !== undefined && isEffectKind(name) ? [name] : [];
          }),
        ),
      ].toSorted(
        Order.mapInput(Order.Number, (kind: EffectKind) => EffectKind.literals.indexOf(kind)),
      ),
      oilBonus: inputs.category === undefined ? undefined : rules.oilBonus(inputs.category),
      carried: inputs.carried,
      levelled,
      resistances: (bonuses) =>
        RESISTANCE_ATTRIBUTES.flatMap(([type, attribute]) => {
          if (bonuses === undefined && bonusChanges.has(attribute)) return [];
          const raw = value(
            attribute,
            bonuses === undefined || bonuses === 0 ? [] : [[bonus, bonuses]],
          );
          const capped = round(Math.min(RESISTANCE_CAP, raw));
          return capped === 0 ? [] : [{ type, value: capped }];
        }),
    };
  };
}

// The items of a template's inventory the body always gives: trophies and mutagens the loot window
// lists (`NoDrop` and `NoShow` left out; container.ws, `TakeAllItems`).
export function carriedItems(
  index: Pick<LootIndex, "items">,
): (item: string) => ItemId | undefined {
  return (name) => {
    const item = index.items.get(name);
    if (item === undefined || !lootableItem(item)) return undefined;
    const kept =
      item.category === TROPHY_CATEGORY || (item.definition?.tags ?? []).includes(MUTAGEN_TAG);
    return kept ? decodeItemId(name) : undefined;
  };
}

// The base oil of each attack power bonus: the `oil` item with that attribute and the lowest
// ability level, the name breaking ties.
export function baseOils(
  index: Pick<LootIndex, "items" | "abilities">,
): (bonus: string) => ItemId | undefined {
  const best = new Map<string, { readonly name: string; readonly level: number }>();
  for (const [name, item] of index.items) {
    if (item.category !== "oil") continue;
    const attributes = (item.definition?.abilities ?? []).flatMap(
      (ability) => index.abilities?.get(ability) ?? [],
    );
    const level = attributes
      .filter((attribute) => attribute.name === "level")
      .reduce((sum, attribute) => sum + attribute.min, 0);
    for (const { name: attribute } of attributes) {
      if (!attribute.endsWith("_attack_power")) continue;
      const known = best.get(attribute);
      if (
        known === undefined ||
        level < known.level ||
        (level === known.level && Order.String(name, known.name) < 0)
      ) {
        best.set(attribute, { name, level });
      }
    }
  }
  return (bonus) => {
    const found = best.get(bonus);
    return found === undefined ? undefined : decodeItemId(found.name);
  };
}

// What the entry aggregates need of one joined template and of the spawns that place it.
export interface EntryTemplate {
  readonly path: string;
  readonly traits: MonsterTraits;
  // The level bonuses at the template's own or quest-set level; absent when set at run time.
  readonly bonuses: number | undefined;
}

// An entry's traits across its live templates: how many use each health type, the resistance
// ranges at the levels the spawns give them (their own level when no spawn places them), the
// immunities they share, the base oil of each category and every trophy or mutagen they carry.
export function entryTraits(
  templates: ReadonlyArray<EntryTemplate>,
  placed: (path: string) => ReadonlyArray<number | undefined>,
  carried: (item: string) => ItemId | undefined,
  oil: (bonus: string) => ItemId | undefined,
): Partial<BestiaryEntry> {
  const live = templates.filter(({ path, traits }) => isLiveTemplate(path, traits));
  if (live.length === 0) return {};
  const healthTypes = HEALTH_TYPES.flatMap((type) => {
    const kinds = live.filter(({ traits }) => traits.healthType === type).length;
    return kinds === 0 ? [] : [{ type, kinds }];
  });
  const ranges = new Map<ResistanceType, { min: number; max: number }>();
  const samples = live.flatMap(({ path, traits, bonuses }) => {
    const levels = placed(path);
    return (levels.length === 0 ? [bonuses] : [...new Set(levels)]).map((at) => ({
      traits,
      at,
      of: new Map(traits.resistances(at).map(({ type, value }) => [type, value])),
    }));
  });
  for (const type of RESISTANCE_ORDER) {
    const known = samples
      .filter(({ traits, at }) => at !== undefined || !traits.levelled.has(type))
      .map(({ of }) => of.get(type) ?? 0);
    if (known.length === 0) continue;
    const [min, max] = [Math.min(...known), Math.max(...known)];
    if (min !== 0 || max !== 0) ranges.set(type, { min, max });
  }
  const resistances = [...ranges].map(([type, range]) => ({ type, ...range }));
  const immunities = live
    .map(({ traits }) => traits.immunities)
    .reduce((shared, each) => shared.filter((kind) => each.includes(kind)));
  const oils = [
    ...new Set(
      live.flatMap(({ traits }) =>
        traits.oilBonus === undefined ? [] : (oil(traits.oilBonus) ?? []),
      ),
    ),
  ].toSorted(Order.String);
  const carries = [
    ...new Set(live.flatMap(({ traits }) => traits.carried.flatMap((item) => carried(item) ?? []))),
  ].toSorted(Order.String);
  return {
    healthTypes,
    ...(live.some(({ traits }) => traits.flies) ? { flies: true } : {}),
    ...(live.some(({ traits }) => traits.regenerates) ? { regenerates: true } : {}),
    ...(resistances.length === 0 ? {} : { resistances }),
    ...(immunities.length === 0 ? {} : { immunities }),
    ...(oils.length === 0 ? {} : { oils }),
    ...(carries.length === 0 ? {} : { carries }),
  };
}
